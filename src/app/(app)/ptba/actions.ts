"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission, displayName } from "@/lib/auth/session";
import { audit, auditChanges } from "@/lib/audit";
import { refreshActivityProgress } from "@/lib/ptba";
import { codesFrozen, nextRank, renumberYear } from "@/lib/ptba-structure";
import { quarterLabels, quartersFromDates } from "@/lib/ptba-periods";
import { PTBA_ACTIVITY_STATUS_LABELS, PTBA_YEAR_STATUS_LABELS } from "@/lib/strategy-labels";
import { PtbaActivityStatus, PtbaYearStatus } from "@/generated/prisma/enums";
import type { FormState } from "@/components/ui";

const optionalId = z
  .string()
  .optional()
  .transform((v) => (v ? v : null));
const optionalText = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : null));
const amount = (message: string) =>
  z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? Number(v.replace(/\s/g, "").replace(",", ".")) : 0))
    .refine((v) => Number.isFinite(v) && v >= 0, message);

const asDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

// ─── Exercices PTBA ─────────────────────────────────────────────────────────

const requiredDate = (message: string) =>
  z
    .string({ error: message })
    .trim()
    .min(1, message)
    .transform((v) => new Date(`${v}T00:00:00Z`))
    .refine((v) => !Number.isNaN(v.getTime()), "Date invalide.");

const yearSchema = z
  .object({
    year: z.coerce.number().int().min(2000, "Année invalide.").max(2100, "Année invalide."),
    label: z.string().trim().min(2, "Intitulé requis."),
    planId: optionalId,
    status: z.enum(PtbaYearStatus),
    startDate: requiredDate("Date de début requise."),
    endDate: requiredDate("Date de fin requise."),
    comment: optionalText,
  })
  .refine((d) => d.endDate > d.startDate, { path: ["endDate"], message: "La date de fin doit être postérieure à la date de début." });

export async function savePtbaYear(yearId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requirePermission("ptba.manage");
  const parsed = yearSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const data = parsed.data;

  const duplicate = await db.ptbaYear.findUnique({ where: { year: data.year } });
  if (duplicate && duplicate.id !== yearId) return { error: `L’exercice ${data.year} existe déjà.` };

  if (yearId) {
    const before = await db.ptbaYear.findUniqueOrThrow({ where: { id: yearId }, include: { plan: true } });
    const after = await db.ptbaYear.update({ where: { id: yearId }, data, include: { plan: true } });
    await auditChanges(
      { actor: user, entity: "Exercice PTBA", entityId: yearId, entityLabel: after.label },
      {
        year: String(before.year),
        label: before.label,
        plan: before.plan?.code ?? null,
        status: PTBA_YEAR_STATUS_LABELS[before.status],
        startDate: asDate(before.startDate),
        endDate: asDate(before.endDate),
        comment: before.comment,
      },
      {
        year: String(after.year),
        label: after.label,
        plan: after.plan?.code ?? null,
        status: PTBA_YEAR_STATUS_LABELS[after.status],
        startDate: asDate(after.startDate),
        endDate: asDate(after.endDate),
        comment: after.comment,
      },
      {
        year: "Année",
        label: "Intitulé",
        plan: "Plan stratégique",
        status: "Statut",
        startDate: "Date de début",
        endDate: "Date de fin",
        comment: "Description",
      },
    );
  } else {
    const created = await db.ptbaYear.create({ data });
    await audit({ actor: user, action: "CREATE", entity: "Exercice PTBA", entityId: created.id, entityLabel: created.label });
  }
  revalidatePath("/ptba");
  return { success: yearId ? "Exercice mis à jour." : `Exercice ${data.year} créé.` };
}

export async function deletePtbaYear(yearId: string) {
  const user = await requirePermission("ptba.manage");
  const year = await db.ptbaYear.findUnique({ where: { id: yearId }, include: { activities: true } });
  if (!year || year.activities.length > 0) return;
  await db.ptbaYear.delete({ where: { id: yearId } });
  await audit({ actor: user, action: "DELETE", entity: "Exercice PTBA", entityId: yearId, entityLabel: year.label });
  revalidatePath("/ptba");
}

// ─── Activités PTBA ─────────────────────────────────────────────────────────

/**
 * Activité (refonte P1, RG-05, RG-07, RG-17) : rattachement obligatoire à un résultat attendu
 * de l'exercice, direction pilote, responsable principal et période obligatoires. Le code est
 * calculé à partir du résultat (1.3.1.4) et les trimestres à partir des dates.
 */
const activitySchema = z
  .object({
    yearId: z.string().min(1, "Exercice requis."),
    resultId: z.string({ error: "Sélectionnez le résultat attendu." }).min(1, "Sélectionnez le résultat attendu."),
    name: z.string().trim().min(2, "Intitulé requis."),
    description: optionalText,
    ownerId: z.string({ error: "Responsable principal requis." }).min(1, "Responsable principal requis."),
    directionId: z.string({ error: "Direction pilote requise." }).min(1, "Direction pilote requise."),
    startDate: requiredDate("Date de début requise."),
    endDate: requiredDate("Date de fin requise."),
    priorityId: optionalId,
    status: z.enum(PtbaActivityStatus),
    progressManual: z
      .string()
      .optional()
      .transform((v) => (v?.trim() ? Number(v.replace(",", ".")) : null))
      .refine((v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 100), "Avancement invalide (0 à 100)."),
    progressComment: optionalText,
    budgetHr: amount("Budget RH invalide."),
    budgetServices: amount("Budget prestations invalide."),
    budgetInvestment: amount("Budget investissements invalide."),
    budgetOperating: amount("Budget fonctionnement invalide."),
    committed: amount("Montant engagé invalide."),
    paid: amount("Montant payé invalide."),
    participants: z.string().optional(),
    indicators: z.string().optional(),
  })
  .refine((d) => d.endDate >= d.startDate, {
    path: ["endDate"],
    message: "La date de fin doit suivre la date de début.",
  });

const ACTIVITY_LABELS = {
  code: "Code",
  name: "Intitulé",
  description: "Description",
  result: "Résultat attendu",
  indicators: "IOV contributifs",
  owner: "Responsable principal",
  direction: "Direction pilote",
  startDate: "Date de début",
  endDate: "Date de fin",
  priority: "Priorité",
  status: "Statut",
  progressManual: "Avancement forcé (%)",
  progressComment: "Justification de l’avancement",
  quarters: "Trimestres",
  budgetHr: "Budget ressources humaines",
  budgetServices: "Budget prestations",
  budgetInvestment: "Budget investissements",
  budgetOperating: "Budget fonctionnement",
  committed: "Montant engagé hors projets",
  paid: "Montant payé hors projets",
};

const activityInclude = {
  owner: true,
  direction: true,
  priority: true,
  ptbaResult: true,
  indicators: { include: { indicator: true } },
} as const;

type ActivityView = {
  code: string;
  name: string;
  description: string | null;
  ptbaResult: { code: string } | null;
  indicators: { indicator: { code: string } }[];
  owner: { firstName: string; lastName: string } | null;
  direction: { name: string } | null;
  startDate: Date | null;
  endDate: Date | null;
  priority: { label: string } | null;
  status: PtbaActivityStatus;
  progressManual: { toString(): string } | null;
  progressComment: string | null;
  q1: boolean;
  q2: boolean;
  q3: boolean;
  q4: boolean;
  budgetHr: { toString(): string };
  budgetServices: { toString(): string };
  budgetInvestment: { toString(): string };
  budgetOperating: { toString(): string };
  committed: { toString(): string };
  paid: { toString(): string };
};

const activityView = (a: ActivityView) => ({
  code: a.code,
  name: a.name,
  description: a.description,
  result: a.ptbaResult?.code ?? null,
  indicators: a.indicators.map((i) => i.indicator.code).sort().join(", ") || null,
  owner: a.owner ? displayName(a.owner) : null,
  direction: a.direction?.name ?? null,
  startDate: asDate(a.startDate),
  endDate: asDate(a.endDate),
  priority: a.priority?.label ?? null,
  status: PTBA_ACTIVITY_STATUS_LABELS[a.status],
  progressManual: a.progressManual === null ? null : String(a.progressManual),
  progressComment: a.progressComment,
  quarters: quarterLabels(a).join(", ") || "—",
  budgetHr: String(a.budgetHr),
  budgetServices: String(a.budgetServices),
  budgetInvestment: String(a.budgetInvestment),
  budgetOperating: String(a.budgetOperating),
  committed: String(a.committed),
  paid: String(a.paid),
});

const splitIds = (raw: string | undefined) => (raw ?? "").split(",").map((v) => v.trim()).filter(Boolean);

export async function saveActivity(
  activityId: string | null,
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requirePermission("ptba.manage");
  const parsed = activitySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { participants, indicators, resultId, ...data } = parsed.data;

  const year = await db.ptbaYear.findUnique({ where: { id: data.yearId } });
  if (!year) return { error: "Exercice introuvable." };
  if (year.status === "CLOS") return { error: "Cet exercice est clos : les activités ne sont plus modifiables." };

  // État avant modification, lu avant l'écriture pour que l'historique compare deux états distincts.
  const before = activityId ? await db.ptbaActivity.findUnique({ where: { id: activityId }, include: activityInclude }) : null;
  if (activityId && !before) return { error: "Activité introuvable." };
  if (before && before.yearId !== data.yearId) return { error: "Une activité ne change pas d’exercice." };

  const result = await db.ptbaResult.findUnique({
    where: { id: resultId },
    include: { indicators: { select: { id: true } }, objective: { include: { axis: true } } },
  });
  if (!result || result.objective.axis.yearId !== year.id) {
    return { fieldErrors: { resultId: ["Ce résultat n’appartient pas à l’exercice."] } };
  }
  const resultChanged = before?.ptbaResultId !== resultId;
  if (resultChanged && !(result.active && result.objective.active && result.objective.axis.active)) {
    return { fieldErrors: { resultId: ["Ce résultat est inactif."] } };
  }
  if (resultChanged && result.objective.axis.unclassified) {
    return { fieldErrors: { resultId: ["Choisissez un résultat de la structure, pas « À classer »."] } };
  }

  if (year.startDate && year.endDate && (data.startDate < year.startDate || data.endDate > year.endDate)) {
    return {
      fieldErrors: {
        endDate: [`La période doit s’inscrire dans l’exercice (${asDate(year.startDate)} au ${asDate(year.endDate)}).`],
      },
    };
  }
  const quarters = quartersFromDates(asDate(data.startDate)!, asDate(data.endDate)!, year.year);
  if (!quarters.q1 && !quarters.q2 && !quarters.q3 && !quarters.q4) {
    return { fieldErrors: { endDate: [`La période ne couvre aucun trimestre de ${year.year}.`] } };
  }
  if (data.progressManual !== null && !data.progressComment) {
    return { fieldErrors: { progressComment: ["Justifiez l’avancement saisi manuellement."] } };
  }

  const participantIds = splitIds(participants);
  const allowedIndicators = new Set(result.indicators.map((i) => i.id));
  const indicatorIds = splitIds(indicators).filter((id) => allowedIndicators.has(id));

  const activity = await db.$transaction(async (tx) => {
    const fields = { ...data, ...quarters, ptbaResultId: resultId };
    let id = activityId;
    if (!id || resultChanged) {
      const rank = nextRank(await tx.ptbaActivity.findMany({ where: { ptbaResultId: resultId, id: { not: id ?? "" } }, select: { rank: true } }));
      const provisional = { ...fields, rank, code: `~${crypto.randomUUID()}` };
      id = id
        ? (await tx.ptbaActivity.update({ where: { id }, data: provisional })).id
        : (await tx.ptbaActivity.create({ data: provisional })).id;
      await renumberYear(tx, year.id, !codesFrozen(year.status));
    } else {
      await tx.ptbaActivity.update({ where: { id }, data: fields });
    }

    await tx.ptbaParticipant.deleteMany({ where: { activityId: id, userId: { notIn: participantIds } } });
    for (const userId of participantIds) {
      await tx.ptbaParticipant.upsert({
        where: { activityId_userId: { activityId: id, userId } },
        update: {},
        create: { activityId: id, userId },
      });
    }
    await tx.ptbaActivityIndicator.deleteMany({ where: { activityId: id } });
    if (indicatorIds.length > 0) {
      await tx.ptbaActivityIndicator.createMany({ data: indicatorIds.map((indicatorId) => ({ activityId: id!, indicatorId })) });
    }
    return tx.ptbaActivity.findUniqueOrThrow({ where: { id }, include: activityInclude });
  });

  if (activityId && before) {
    await auditChanges(
      { actor: user, entity: "Activité PTBA", entityId: activityId, entityLabel: `${activity.code} — ${activity.name}` },
      activityView(before),
      activityView(activity),
      ACTIVITY_LABELS,
    );
  } else {
    await audit({
      actor: user,
      action: "CREATE",
      entity: "Activité PTBA",
      entityId: activity.id,
      entityLabel: `${activity.code} — ${activity.name}`,
    });
  }

  await refreshActivityProgress(activity.id);
  revalidatePath("/ptba");
  revalidatePath("/ptba/structure");
  revalidatePath("/ptba/assistant");
  revalidatePath(`/ptba/${activity.id}`);
  return { success: activityId ? "Activité mise à jour." : `Activité ${activity.code} ajoutée.` };
}

export async function deleteActivity(activityId: string) {
  const user = await requirePermission("ptba.manage");
  const activity = await db.ptbaActivity.findUnique({ where: { id: activityId }, include: { year: true } });
  if (!activity || activity.year.status === "CLOS") return;

  await db.$transaction(async (tx) => {
    await tx.ptbaActivity.delete({ where: { id: activityId } });
    await renumberYear(tx, activity.yearId, !codesFrozen(activity.year.status));
  });
  await audit({
    actor: user,
    action: "DELETE",
    entity: "Activité PTBA",
    entityId: activityId,
    entityLabel: `${activity.code} — ${activity.name}`,
  });
  revalidatePath("/ptba");
  revalidatePath("/ptba/structure");
  redirect(`/ptba?exercice=${activity.yearId}`);
}

/** Mise à jour rapide du statut depuis le portefeuille. */
export async function setActivityStatus(activityId: string, formData: FormData) {
  const user = await requirePermission("ptba.manage");
  const raw = String(formData.get("status") ?? "");
  if (!(raw in PTBA_ACTIVITY_STATUS_LABELS)) return;
  const status = raw as PtbaActivityStatus;

  const before = await db.ptbaActivity.findUnique({ where: { id: activityId }, include: { year: true } });
  if (!before || before.year.status === "CLOS") return;

  await db.ptbaActivity.update({ where: { id: activityId }, data: { status } });
  await audit({
    actor: user,
    action: "UPDATE",
    entity: "Activité PTBA",
    entityId: activityId,
    entityLabel: `${before.code} — ${before.name}`,
    field: "Statut",
    oldValue: PTBA_ACTIVITY_STATUS_LABELS[before.status],
    newValue: PTBA_ACTIVITY_STATUS_LABELS[status],
  });
  revalidatePath("/ptba");
  revalidatePath(`/ptba/${activityId}`);
}
