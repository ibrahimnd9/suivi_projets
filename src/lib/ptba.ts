import "server-only";
import { db } from "@/lib/db";
import { PTBA_CLOSED_STATUSES } from "@/lib/strategy-labels";
import type { Prisma } from "@/generated/prisma/client";
import type { PtbaActivityStatus } from "@/generated/prisma/enums";

export { STRATEGIC_STATUS_LABELS, PTBA_ACTIVITY_STATUS_LABELS, PTBA_YEAR_STATUS_LABELS } from "@/lib/strategy-labels";

const num = (value: { toString(): string } | null | undefined) =>
  value === null || value === undefined ? 0 : Number(value.toString());

export const activityInclude = {
  year: true,
  owner: true,
  direction: true,
  priority: true,
  ptbaResult: { include: { objective: { include: { axis: true } } } },
  indicators: { include: { indicator: true }, orderBy: { indicator: { code: "asc" } } },
  roles: { where: { endDate: null }, include: { user: true }, orderBy: { startDate: "asc" } },
  budgetLines: { include: { nature: true }, orderBy: { nature: { sortOrder: "asc" } } },
  prerequisites: { select: { blocking: true, status: true, expectedDate: true } },
  projectLinks: {
    include: {
      project: {
        include: {
          status: true,
          budgetLines: { select: { initial: true, revised: true, committed: true, spent: true } },
        },
      },
    },
    orderBy: { project: { code: "asc" } },
  },
} satisfies Prisma.PtbaActivityInclude;

export type ActivityRow = Prisma.PtbaActivityGetPayload<{ include: typeof activityInclude }>;

/** Budget prévu d'une activité : somme de ses lignes par nature (lot P2). */
export function plannedBudget(activity: { budgetLines: { planned: { toString(): string } }[] }) {
  return activity.budgetLines.reduce((sum, line) => sum + num(line.planned), 0);
}

type Amount = { toString(): string };
type BudgetLineAmounts = { initial: Amount; revised: Amount | null; committed: Amount; spent: Amount };
type LinkWithBudget = { contribution: Amount; project: { budgetLines: BudgetLineAmounts[] } };

/** Montants d'un projet (budget de référence = révisé, sinon initial), avant imputation. */
export function projectAmounts(lines: BudgetLineAmounts[]) {
  return lines.reduce(
    (sum, l) => ({
      budget: sum.budget + (l.revised === null ? num(l.initial) : num(l.revised)),
      committed: sum.committed + num(l.committed),
      spent: sum.spent + num(l.spent),
    }),
    { budget: 0, committed: 0, spent: 0 },
  );
}

/** Part d'un projet imputée à une activité, au prorata de sa contribution. */
export function imputedAmounts(link: LinkWithBudget) {
  const share = num(link.contribution) / 100;
  const total = projectAmounts(link.project.budgetLines);
  return { budget: total.budget * share, committed: total.committed * share, spent: total.spent * share };
}

export type ActivityBudget = {
  planned: number;
  /** Saisi directement sur l'activité : dépenses hors projets. */
  directCommitted: number;
  directPaid: number;
  /** Budgets, engagements et dépenses des projets liés, imputés au prorata. */
  projectsBudget: number;
  projectsCommitted: number;
  projectsSpent: number;
  committed: number;
  paid: number;
  balance: number;
  /** Consommé ÷ prévu ; null si le prévu est nul : « non calculable » (§ 8.2). */
  executionRate: number | null;
  variance: number;
};

/**
 * Exécution budgétaire consolidée d'une activité PTBA (SF-09) : saisie directe hors projets,
 * plus la part des projets liés. Chaque projet n'est imputé qu'au prorata de sa contribution,
 * et la somme de ses contributions dans un exercice ne dépasse jamais 100 % : rien n'est compté deux fois.
 */
export function activityBudget(
  activity: Parameters<typeof plannedBudget>[0] & { committed: Amount; paid: Amount; projectLinks?: LinkWithBudget[] },
): ActivityBudget {
  const planned = plannedBudget(activity);
  const directCommitted = num(activity.committed);
  const directPaid = num(activity.paid);
  const projects = (activity.projectLinks ?? []).map(imputedAmounts).reduce(
    (sum, a) => ({ budget: sum.budget + a.budget, committed: sum.committed + a.committed, spent: sum.spent + a.spent }),
    { budget: 0, committed: 0, spent: 0 },
  );
  const committed = directCommitted + projects.committed;
  const paid = directPaid + projects.spent;
  return {
    planned,
    directCommitted,
    directPaid,
    projectsBudget: projects.budget,
    projectsCommitted: projects.committed,
    projectsSpent: projects.spent,
    committed,
    paid,
    balance: planned - committed - paid,
    executionRate: planned > 0 ? (paid / planned) * 100 : null,
    variance: planned - paid,
  };
}

/**
 * Part d'un projet déjà imputée aux activités d'un exercice (hors lien `exceptLinkId`).
 * Le total ne peut pas dépasser 100 %.
 */
export async function projectShareInYear(projectId: string, yearId: string, exceptLinkId?: string) {
  const links = await db.ptbaProjectLink.findMany({
    where: { projectId, activity: { yearId }, ...(exceptLinkId && { id: { not: exceptLinkId } }) },
    select: { contribution: true },
  });
  return links.reduce((sum, l) => sum + num(l.contribution), 0);
}

/**
 * Avancement d'une activité : moyenne des projets liés pondérée par leur contribution.
 * Une valeur saisie manuellement prime sur le calcul.
 */
export function computeActivityProgress(activity: {
  progressManual: { toString(): string } | null;
  projectLinks: { contribution: { toString(): string }; project: { progress: { toString(): string } } }[];
}): { value: number; source: "manuel" | "projets" | "aucun" } {
  if (activity.progressManual !== null) return { value: num(activity.progressManual), source: "manuel" };
  if (activity.projectLinks.length === 0) return { value: 0, source: "aucun" };

  const weight = activity.projectLinks.reduce((sum, link) => sum + num(link.contribution), 0);
  if (weight === 0) return { value: 0, source: "projets" };
  const total = activity.projectLinks.reduce(
    (sum, link) => sum + num(link.project.progress) * num(link.contribution),
    0,
  );
  return { value: total / weight, source: "projets" };
}

export const isActivityClosed = (status: PtbaActivityStatus) => PTBA_CLOSED_STATUSES.includes(status);

/** Une activité est en retard si sa date de fin est dépassée sans être soldée. */
export function isActivityLate(
  activity: { endDate: Date | null; status: PtbaActivityStatus },
  now = new Date(),
) {
  return !!activity.endDate && activity.endDate < now && !isActivityClosed(activity.status);
}

/** Recalcule et enregistre l'avancement d'une activité à partir des projets liés. */
export async function refreshActivityProgress(activityId: string) {
  const activity = await db.ptbaActivity.findUnique({
    where: { id: activityId },
    include: { projectLinks: { include: { project: { select: { progress: true } } } } },
  });
  if (!activity) return;
  const { value } = computeActivityProgress(activity);
  await db.ptbaActivity.update({
    where: { id: activityId },
    data: { progress: Math.round(value * 100) / 100 },
  });
}

/** Recalcule toutes les activités liées à un projet (après évolution de son avancement). */
export async function refreshActivitiesOfProject(projectId: string) {
  const links = await db.ptbaProjectLink.findMany({ where: { projectId }, select: { activityId: true } });
  for (const link of links) await refreshActivityProgress(link.activityId);
}

export type PtbaTotals = {
  count: number;
  done: number;
  late: number;
  suspended: number;
  executionRate: number;
  budgetPlanned: number;
  budgetPaid: number;
  budgetCommitted: number;
  /** null si rien n'est prévu : « non calculable » */
  budgetRate: number | null;
};

/** Indicateurs consolidés d'un ensemble d'activités. */
export function ptbaTotals(activities: ActivityRow[], now = new Date()): PtbaTotals {
  const count = activities.length;
  const done = activities.filter((a) => a.status === "TERMINEE").length;
  const late = activities.filter((a) => isActivityLate(a, now) || a.status === "EN_RETARD").length;
  const suspended = activities.filter((a) => a.status === "SUSPENDUE").length;
  const progressSum = activities.reduce((sum, a) => sum + computeActivityProgress(a).value, 0);
  const budgets = activities.map(activityBudget);
  const budgetPlanned = budgets.reduce((sum, b) => sum + b.planned, 0);
  const budgetPaid = budgets.reduce((sum, b) => sum + b.paid, 0);
  const budgetCommitted = budgets.reduce((sum, b) => sum + b.committed, 0);

  return {
    count,
    done,
    late,
    suspended,
    executionRate: count > 0 ? progressSum / count : 0,
    budgetPlanned,
    budgetPaid,
    budgetCommitted,
    budgetRate: budgetPlanned > 0 ? (budgetPaid / budgetPlanned) * 100 : null,
  };
}

/** Préalable bloquant non levé dont l'échéance est passée ou dont l'activité démarre sous 15 jours. */
export function prerequisiteAtRisk(
  prerequisite: { blocking: boolean; status: string; expectedDate: Date | null },
  activity: { startDate: Date | null },
  now = new Date(),
) {
  if (!prerequisite.blocking || prerequisite.status === "LEVE" || prerequisite.status === "ABANDONNE") return false;
  const soon = new Date(now.getTime() + 15 * 86_400_000);
  return (!!prerequisite.expectedDate && prerequisite.expectedDate < now) || (!!activity.startDate && activity.startDate <= soon);
}

export const activityAtRisk = (
  activity: { startDate: Date | null; prerequisites: { blocking: boolean; status: string; expectedDate: Date | null }[] },
  now = new Date(),
) => activity.prerequisites.some((p) => prerequisiteAtRisk(p, activity, now));

/** Exercice PTBA à afficher par défaut : celui en exécution, sinon le plus récent. */
export async function defaultPtbaYear() {
  return (
    (await db.ptbaYear.findFirst({ where: { status: "EN_EXECUTION" }, orderBy: { year: "desc" } })) ??
    (await db.ptbaYear.findFirst({ orderBy: { year: "desc" } }))
  );
}

/** Ordre hiérarchique des activités (axe, objectif, résultat, rang) : 1.2 avant 1.10. */
export const activityOrder = [
  { ptbaResult: { objective: { axis: { rank: "asc" } } } },
  { ptbaResult: { objective: { rank: "asc" } } },
  { ptbaResult: { rank: "asc" } },
  { rank: "asc" },
  { code: "asc" },
] satisfies Prisma.PtbaActivityOrderByWithRelationInput[];
