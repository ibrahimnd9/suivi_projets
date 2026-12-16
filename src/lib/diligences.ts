import "server-only";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import type { Profile } from "@/generated/prisma/enums";
import { committeeValidators } from "@/lib/teams";
import { DELIVERABLE_STATUS_LABELS } from "@/lib/deliverable-labels";

/**
 * Circuit de référence du cahier v2.1 :
 * À faire → En cours → Achevée en attente de validation → Validée ou À corriger.
 * Bloquée, Suspendue, Clôturée et Annulée suivent des circuits distincts.
 */
export const DILIGENCE_STATUS = {
  A_FAIRE: "A_FAIRE",
  EN_COURS: "EN_COURS",
  ACHEVEE_VALIDATION: "ACHEVEE_VALIDATION",
  A_CORRIGER: "A_CORRIGER",
  VALIDEE: "VALIDEE",
  BLOQUEE: "BLOQUEE",
  SUSPENDUE: "SUSPENDUE",
  CLOTUREE: "CLOTUREE",
  ANNULEE: "ANNULEE",
} as const;

export type DiligenceStatusCode = (typeof DILIGENCE_STATUS)[keyof typeof DILIGENCE_STATUS];

/** Qui peut déclencher chaque transition. */
export type TransitionActor = "responsable" | "validateur" | "chef";

type Transition = { to: DiligenceStatusCode; label: string; by: TransitionActor[]; reason?: "obligatoire" };

/** Transitions autorisées depuis chaque statut. Toute autre transition est refusée. */
export const TRANSITIONS: Record<DiligenceStatusCode, Transition[]> = {
  A_FAIRE: [
    { to: "EN_COURS", label: "Démarrer", by: ["responsable", "chef"] },
    { to: "BLOQUEE", label: "Signaler un blocage", by: ["responsable", "chef"], reason: "obligatoire" },
    { to: "ANNULEE", label: "Annuler", by: ["chef"], reason: "obligatoire" },
    { to: "SUSPENDUE", label: "Suspendre", by: ["chef"], reason: "obligatoire" },
  ],
  EN_COURS: [
    { to: "ACHEVEE_VALIDATION", label: "Soumettre à validation", by: ["responsable"] },
    { to: "BLOQUEE", label: "Signaler un blocage", by: ["responsable", "chef"], reason: "obligatoire" },
    { to: "SUSPENDUE", label: "Suspendre", by: ["chef"], reason: "obligatoire" },
    { to: "ANNULEE", label: "Annuler", by: ["chef"], reason: "obligatoire" },
  ],
  ACHEVEE_VALIDATION: [
    { to: "VALIDEE", label: "Valider", by: ["validateur"] },
    { to: "A_CORRIGER", label: "Retourner à corriger", by: ["validateur"], reason: "obligatoire" },
  ],
  A_CORRIGER: [
    { to: "EN_COURS", label: "Reprendre les corrections", by: ["responsable"] },
    { to: "ANNULEE", label: "Annuler", by: ["chef"], reason: "obligatoire" },
  ],
  VALIDEE: [
    { to: "CLOTUREE", label: "Clôturer", by: ["chef"] },
    { to: "EN_COURS", label: "Rouvrir", by: ["chef"], reason: "obligatoire" },
  ],
  BLOQUEE: [
    { to: "EN_COURS", label: "Débloquer", by: ["responsable", "chef"] },
    { to: "ANNULEE", label: "Annuler", by: ["chef"], reason: "obligatoire" },
    { to: "SUSPENDUE", label: "Suspendre", by: ["chef"], reason: "obligatoire" },
  ],
  SUSPENDUE: [{ to: "EN_COURS", label: "Reprendre", by: ["chef"] }],
  CLOTUREE: [{ to: "EN_COURS", label: "Rouvrir", by: ["chef"], reason: "obligatoire" }],
  ANNULEE: [{ to: "A_FAIRE", label: "Réactiver", by: ["chef"], reason: "obligatoire" }],
};

/**
 * Statuts dans lesquels contributions, pondérations et avancements sont figés : pendant
 * l'examen du validateur, puis une fois la diligence validée, clôturée ou annulée.
 * Une modification passe par un retour « À corriger » ou une réouverture motivée.
 */
const FROZEN_STATUSES: string[] = [
  DILIGENCE_STATUS.ACHEVEE_VALIDATION,
  DILIGENCE_STATUS.VALIDEE,
  DILIGENCE_STATUS.CLOTUREE,
  DILIGENCE_STATUS.ANNULEE,
];

export const contributionsFrozen = (statusCode: string) => FROZEN_STATUSES.includes(statusCode);

export const diligenceInclude = {
  owner: true,
  validator: true,
  validatorTeam: { include: { members: { include: { user: true } } } },
  status: true,
  priority: true,
  meeting: true,
  incident: { select: { id: true, code: true, title: true } },
  contributions: { include: { user: true }, orderBy: { createdAt: "asc" } },
  deadlineRequests: {
    include: { requestedBy: true, decidedBy: true },
    orderBy: { createdAt: "desc" },
  },
  documents: { include: { uploadedBy: true }, orderBy: { createdAt: "desc" } },
  requiredDeliverables: { select: { id: true, name: true, status: true }, orderBy: { name: "asc" } },
} satisfies Prisma.DiligenceInclude;

export type DiligenceDetail = Prisma.DiligenceGetPayload<{ include: typeof diligenceInclude }>;

type Viewer = { id: string; profile: Profile; directionId: string | null };
type ProjectContext = { ownerId: string | null; leadId: string | null; directionId: string | null };

const num = (value: Prisma.Decimal | number | null) => (value === null ? 0 : Number(value));

/** Le chef de projet au sens du cahier : responsable ou chef du projet, manager porteur, administrateur. */
export function isProjectLead(user: Viewer, project: ProjectContext) {
  if (user.profile === "ADMIN") return true;
  if (project.ownerId === user.id || project.leadId === user.id) return true;
  return user.profile === "MANAGER" && !!project.directionId && project.directionId === user.directionId;
}

/**
 * Un responsable de rang suffisant finalise sa diligence sans validateur distinct
 * (cahier v2.1, SF-06 bis). Un utilisateur ordinaire ou externe a besoin d'un validateur désigné.
 */
export function needsValidator(ownerProfile: Profile | null | undefined) {
  return ownerProfile !== "ADMIN" && ownerProfile !== "DIRECTION" && ownerProfile !== "MANAGER";
}

/** Rôles de l'utilisateur sur la diligence, qui déterminent les actions possibles. */
export function diligenceRoles(user: Viewer, diligence: DiligenceDetail, project: ProjectContext) {
  const lead = isProjectLead(user, project);
  const responsable = diligence.ownerId === user.id;
  const contributeur = diligence.contributions.some((c) => c.userId === user.id);
  // Validateur désigné, ou tout membre habilité du comité valideur (SF-04). Sans désignation,
  // le responsable qualifié valide lui-même ; à défaut, le chef de projet.
  const validateur = diligence.validatorId
    ? diligence.validatorId === user.id || user.profile === "ADMIN"
    : diligence.validatorTeam
      ? (diligence.validatorTeam.active && committeeValidators(diligence.validatorTeam.members, diligence.ownerId).includes(user.id)) ||
        user.profile === "ADMIN"
      : (responsable && !needsValidator(diligence.owner?.profile)) || lead;
  return { lead, responsable, contributeur, validateur };
}

/** Mise à jour opérationnelle : responsable, contributeur, chef de projet ou administrateur. */
export function canUpdateDiligence(user: Viewer, diligence: DiligenceDetail, project: ProjectContext) {
  const roles = diligenceRoles(user, diligence, project);
  return roles.lead || roles.responsable || roles.contributeur;
}

/** Transitions réellement ouvertes à cet utilisateur depuis le statut courant. */
export function availableTransitions(user: Viewer, diligence: DiligenceDetail, project: ProjectContext) {
  const roles = diligenceRoles(user, diligence, project);
  const current = (diligence.status.code as DiligenceStatusCode) ?? "A_FAIRE";
  return (TRANSITIONS[current] ?? []).filter((transition) =>
    transition.by.some((actor) =>
      actor === "responsable" ? roles.responsable || roles.lead : actor === "validateur" ? roles.validateur : roles.lead,
    ),
  );
}

/** Avancement consolidé : somme des avancements individuels pondérés. */
export function consolidatedProgress(contributions: { weight: Prisma.Decimal | number; progress: Prisma.Decimal | number }[]) {
  const weight = contributions.reduce((sum, c) => sum + num(c.weight), 0);
  if (weight === 0) return 0;
  const total = contributions.reduce((sum, c) => sum + num(c.progress) * num(c.weight), 0);
  return Math.round((total / weight) * 100) / 100;
}

export function weightTotal(contributions: { weight: Prisma.Decimal | number }[]) {
  return Math.round(contributions.reduce((sum, c) => sum + num(c.weight), 0) * 100) / 100;
}

/**
 * Conditions de soumission (SF-06 bis) : contributions obligatoires terminées,
 * pondérations cohérentes, consolidation effectuée et avancement à 100 %.
 * Les éléments manquants sont retournés pour être affichés explicitement.
 */
export function submissionBlockers(diligence: DiligenceDetail): string[] {
  const blockers: string[] = [];
  if (diligence.contributions.length === 0) {
    blockers.push("Aucune contribution n’est enregistrée.");
    return blockers;
  }
  const total = weightTotal(diligence.contributions);
  if (total !== 100) blockers.push(`La somme des pondérations est de ${total} % au lieu de 100 %.`);

  const pending = diligence.contributions.filter((c) => c.required && num(c.progress) < 100);
  for (const contribution of pending) {
    blockers.push(
      `Contribution de ${contribution.user.firstName} ${contribution.user.lastName.toUpperCase()} à ${num(contribution.progress)} %.`,
    );
  }
  if (consolidatedProgress(diligence.contributions) < 100) {
    blockers.push("L’avancement consolidé n’atteint pas 100 %.");
  }
  // Livrables attendus (SF-06, SF-07) : chacun doit être validé, ou annulé, avant la soumission.
  for (const deliverable of diligence.requiredDeliverables) {
    if (deliverable.status !== "VALIDE" && deliverable.status !== "ANNULE") {
      blockers.push(`Livrable « ${deliverable.name} » non validé (${DELIVERABLE_STATUS_LABELS[deliverable.status].toLowerCase()}).`);
    }
  }
  if (diligence.validatorTeam) {
    if (!diligence.validatorTeam.active) blockers.push(`Le comité valideur « ${diligence.validatorTeam.name} » est désactivé.`);
    else if (committeeValidators(diligence.validatorTeam.members, diligence.ownerId).length === 0) {
      blockers.push(`Le comité « ${diligence.validatorTeam.name} » ne compte aucun membre habilité à valider.`);
    }
  } else if (needsValidator(diligence.owner?.profile) && !diligence.validatorId) {
    blockers.push("Aucun validateur n’est désigné pour cette diligence.");
  }
  return blockers;
}

/** Recalcule et enregistre l'avancement consolidé d'une diligence. */
export async function refreshDiligenceProgress(diligenceId: string) {
  const contributions = await db.diligenceContribution.findMany({
    where: { diligenceId },
    select: { weight: true, progress: true },
  });
  const progress = consolidatedProgress(contributions);
  await db.diligence.update({ where: { id: diligenceId }, data: { progress } });
  return progress;
}

/**
 * Garantit qu'une diligence affectée possède au moins une contribution : le
 * responsable principal porte 100 % tant qu'aucun contributeur n'est ajouté.
 */
export async function ensureOwnerContribution(diligenceId: string, ownerId: string | null) {
  if (!ownerId) return;
  const existing = await db.diligenceContribution.count({ where: { diligenceId } });
  if (existing > 0) return;
  await db.diligenceContribution.create({
    data: { diligenceId, userId: ownerId, weight: 100, required: true, description: "Réalisation de la diligence" },
  });
}

/** Une diligence est en retard si l'échéance est dépassée, hors statuts terminaux et suspension. */
export function isLate(
  diligence: { dueDate: Date | null; suspendedAt: Date | null; status: { meta: unknown } },
  now = new Date(),
) {
  if (diligence.suspendedAt) return false;
  const meta = diligence.status.meta as { done?: boolean } | null;
  return !!diligence.dueDate && diligence.dueDate < now && meta?.done !== true;
}

/** Notification interne déduplicable. Les canaux courriel et Teams arrivent au lot 4. */
export async function notifyUsers(
  userIds: (string | null | undefined)[],
  draft: { level: "INFO" | "ALERTE" | "CRITIQUE"; category: string; title: string; body?: string; link: string; dedupeKey: string },
) {
  const targets = [...new Set(userIds.filter((id): id is string => !!id))];
  for (const userId of targets) {
    await db.notification.createMany({
      data: [
        {
          userId,
          level: draft.level,
          category: draft.category,
          title: draft.title,
          body: draft.body ?? null,
          link: draft.link,
          dedupeKey: draft.dedupeKey,
        },
      ],
      skipDuplicates: true,
    });
  }
}
