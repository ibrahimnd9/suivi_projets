"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission, requireUser, displayName } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { audit } from "@/lib/audit";
import { notifyUsers } from "@/lib/diligences";
import {
  assignSingleRole,
  canManageExecution,
  canReviewDeliverable,
  canSubmitDeliverable,
  canUpdatePrerequisite,
  designatedValidator,
  today,
} from "@/lib/ptba-execution";
import { deleteStoredFile, fileTypeError, safeFileName, storageErrorMessage, storeFile } from "@/lib/storage";
import {
  PTBA_DELIVERABLE_STATUS_LABELS,
  PTBA_PREREQUISITE_STATUS_LABELS,
  PTBA_ROLE_LABELS,
  PTBA_SINGLE_ROLES,
} from "@/lib/strategy-labels";
import { PtbaPrerequisiteStatus, PtbaRole } from "@/generated/prisma/enums";
import type { FormState } from "@/components/ui";

/**
 * Exécution d'une activité PTBA (lot P2) : rôles datés, livrables avec preuve et validation,
 * préalables, budget par nature. Chaque écriture est historisée sur l'activité.
 */

const ENTITY = "Activité PTBA";
const optionalId = z
  .string()
  .optional()
  .transform((v) => (v ? v : null));
const optionalText = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : null));
const optionalDate = z
  .string()
  .optional()
  .transform((v) => (v ? new Date(`${v}T00:00:00Z`) : null))
  .refine((d) => d === null || !Number.isNaN(d.getTime()), "Date invalide.");
const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "—");
const fields = (formData: FormData) =>
  Object.fromEntries([...formData.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;

/** Activité et rôles en cours ; refuse un exercice clos. */
async function loadActivity(activityId: string) {
  const activity = await db.ptbaActivity.findUnique({
    where: { id: activityId },
    include: { year: true, roles: { where: { endDate: null } } },
  });
  if (!activity) return { error: "Activité introuvable." } as const;
  if (activity.year.status === "CLOS") return { error: "Cet exercice est clos : l’exécution n’est plus modifiable." } as const;
  return { activity } as const;
}

const label = (a: { code: string; name: string }) => `${a.code} — ${a.name}`;
const refresh = (activityId: string) => revalidatePath(`/ptba/${activityId}`);

/** Fichier joint facultatif : contrôlé puis stocké sous ptba/<activité>. */
async function optionalUpload(formData: FormData, activityId: string) {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { stored: null } as const;
  const typeError = fileTypeError(file);
  if (typeError) return { error: typeError } as const;
  try {
    const storageKey = await storeFile(`ptba/${activityId}`, file);
    return { stored: { storageKey, fileName: safeFileName(file.name), mimeType: file.type, size: file.size } } as const;
  } catch (error) {
    console.error("Échec du téléversement d'une preuve PTBA", error);
    return { error: storageErrorMessage(error) } as const;
  }
}

// ─── Rôles ───────────────────────────────────────────────────────────────────

const roleSchema = z.object({
  role: z.enum(PtbaRole, { error: "Rôle requis." }),
  userId: optionalId,
  startDate: optionalDate,
  reason: optionalText,
});

/**
 * Affecte un rôle à une date d'effet. Pour un rôle unique, le titulaire en cours est clos à cette
 * date (remplacement) ; un participant s'ajoute aux autres. Aucun rôle n'est supprimé.
 */
export async function assignRole(activityId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const loaded = await loadActivity(activityId);
  if ("error" in loaded) return { error: loaded.error };
  const { activity } = loaded;
  // Changer le responsable principal reste réservé au droit « Gérer le PTBA ».
  const parsed = roleSchema.safeParse(fields(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { role, userId, reason } = parsed.data;
  const startDate = parsed.data.startDate ?? today();
  const allowed = role === "PRINCIPAL" ? can(user.profile, "ptba.manage") : canManageExecution(user, activity.roles);
  if (!allowed) return { error: "Vous n’avez pas le droit d’affecter ce rôle." };
  if (role === "PRINCIPAL" && !userId) return { fieldErrors: { userId: ["Le responsable principal est obligatoire."] } };
  if (role === "PARTICIPANT" && !userId) return { fieldErrors: { userId: ["Choisissez la personne."] } };
  if (userId) {
    const person = await db.user.findUnique({ where: { id: userId }, select: { active: true, profile: true } });
    if (!person?.active || person.profile === "EXTERNE") return { fieldErrors: { userId: ["Choisissez un compte interne actif."] } };
  }

  const holder = userId ? await db.user.findUniqueOrThrow({ where: { id: userId } }) : null;
  if (PTBA_SINGLE_ROLES.includes(role)) {
    const previous = await db.$transaction((tx) =>
      assignSingleRole(tx, { activityId, role, userId, startDate, reason: reason ?? "Remplacement", actorId: user.id }),
    );
    if (previous === undefined) return { success: "Aucun changement : cette personne tient déjà ce rôle." };
    const before = previous ? await db.user.findUnique({ where: { id: previous } }) : null;
    await audit({
      actor: user,
      action: "UPDATE",
      entity: ENTITY,
      entityId: activityId,
      entityLabel: label(activity),
      field: `${PTBA_ROLE_LABELS[role]} (effet au ${day(startDate)})`,
      oldValue: before ? displayName(before) : null,
      newValue: holder ? displayName(holder) : "Aucun",
    });
  } else {
    if (activity.roles.some((r) => r.role === "PARTICIPANT" && r.userId === userId)) {
      return { fieldErrors: { userId: ["Cette personne participe déjà à l’activité."] } };
    }
    await db.ptbaActivityRole.create({ data: { activityId, role, userId: userId!, startDate, assignedById: user.id } });
    await audit({
      actor: user,
      action: "UPDATE",
      entity: ENTITY,
      entityId: activityId,
      entityLabel: label(activity),
      field: `Participant ajouté (effet au ${day(startDate)})`,
      newValue: displayName(holder!),
    });
  }
  if (userId && userId !== user.id) {
    await notifyUsers([userId], {
      level: "INFO",
      category: "DILIGENCE_PTBA_ROLE",
      title: `${PTBA_ROLE_LABELS[role]} : ${activity.code}`,
      body: `Vous êtes désigné(e) ${PTBA_ROLE_LABELS[role].toLowerCase()} de l’activité « ${activity.name} » à compter du ${day(startDate)}.`,
      link: `/ptba/${activityId}`,
      dedupeKey: `ptba-role:${activityId}:${role}:${userId}:${day(startDate)}`,
    });
  }
  refresh(activityId);
  return { success: `${PTBA_ROLE_LABELS[role]} enregistré.` };
}

/** Met fin à un rôle (participant, secondaire, superviseur, validateur) en conservant son historique. */
export async function endRole(roleId: string) {
  const user = await requireUser();
  const row = await db.ptbaActivityRole.findUnique({ where: { id: roleId }, include: { user: true } });
  if (!row || row.endDate) return;
  const loaded = await loadActivity(row.activityId);
  if ("error" in loaded) return;
  const { activity } = loaded;
  if (row.role === "PRINCIPAL" || !canManageExecution(user, activity.roles)) return;
  await db.ptbaActivityRole.update({
    where: { id: roleId },
    data: { endDate: today() < row.startDate ? row.startDate : today(), endReason: "Fin de rôle" },
  });
  await audit({
    actor: user,
    action: "UPDATE",
    entity: ENTITY,
    entityId: activity.id,
    entityLabel: label(activity),
    field: `${PTBA_ROLE_LABELS[row.role]} retiré`,
    oldValue: displayName(row.user),
  });
  refresh(activity.id);
}

// ─── Livrables ───────────────────────────────────────────────────────────────

const deliverableSchema = z.object({
  title: z.string().trim().min(2, "Intitulé requis."),
  description: optionalText,
  typeId: optionalId,
  plannedDate: optionalDate,
  producerId: optionalId,
  validatorId: optionalId,
  mandatory: z
    .string()
    .optional()
    .transform((v) => v === "on"),
});

export async function saveDeliverable(
  activityId: string,
  deliverableId: string | null,
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const loaded = await loadActivity(activityId);
  if ("error" in loaded) return { error: loaded.error };
  const { activity } = loaded;
  if (!canManageExecution(user, activity.roles)) return { error: "Vous n’avez pas le droit de modifier les livrables de cette activité." };
  const parsed = deliverableSchema.safeParse(fields(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const data = parsed.data;
  if (data.producerId && data.producerId === data.validatorId) {
    return { fieldErrors: { validatorId: ["Le validateur doit être distinct du responsable de production."] } };
  }

  if (deliverableId) {
    const before = await db.ptbaDeliverable.findUnique({ where: { id: deliverableId } });
    if (!before || before.activityId !== activityId) return { error: "Livrable introuvable." };
    if (before.status === "VALIDE") return { error: "Ce livrable est validé : il n’est plus modifiable." };
    await db.ptbaDeliverable.update({ where: { id: deliverableId }, data });
  } else {
    const last = await db.ptbaDeliverable.aggregate({ where: { activityId }, _max: { rank: true } });
    await db.ptbaDeliverable.create({ data: { ...data, activityId, rank: (last._max.rank ?? 0) + 1 } });
  }
  await audit({
    actor: user,
    action: "UPDATE",
    entity: ENTITY,
    entityId: activityId,
    entityLabel: label(activity),
    field: deliverableId ? "Livrable modifié" : "Livrable ajouté",
    newValue: `${data.title}${data.mandatory ? "" : " (facultatif)"}`,
  });
  if (data.producerId && data.producerId !== user.id) {
    await notifyUsers([data.producerId], {
      level: "INFO",
      category: "LIVRABLE_PTBA_AFFECTE",
      title: `Livrable à produire : ${data.title}`,
      body: `Activité PTBA ${activity.code} — échéance ${day(data.plannedDate)}.`,
      link: `/ptba/${activityId}#livrables`,
      dedupeKey: `ptba-livrable-affecte:${activityId}:${data.title}:${data.producerId}`,
    });
  }
  refresh(activityId);
  return { success: deliverableId ? "Livrable mis à jour." : "Livrable ajouté." };
}

export async function deleteDeliverable(deliverableId: string) {
  const user = await requireUser();
  const deliverable = await db.ptbaDeliverable.findUnique({ where: { id: deliverableId } });
  if (!deliverable) return;
  const loaded = await loadActivity(deliverable.activityId);
  if ("error" in loaded) return;
  const { activity } = loaded;
  // Un livrable soumis ou validé porte une preuve : on ne l'efface pas.
  if (!canManageExecution(user, activity.roles) || deliverable.status === "SOUMIS" || deliverable.status === "VALIDE") return;
  await db.ptbaDeliverable.delete({ where: { id: deliverableId } });
  if (deliverable.storageKey) await deleteStoredFile(deliverable.storageKey).catch(() => {});
  await audit({
    actor: user,
    action: "UPDATE",
    entity: ENTITY,
    entityId: activity.id,
    entityLabel: label(activity),
    field: "Livrable supprimé",
    oldValue: deliverable.title,
  });
  refresh(activity.id);
}

const submitSchema = z.object({
  link: optionalText.refine((v) => v === null || /^https?:\/\/\S+$/i.test(v), "Le lien doit commencer par http:// ou https://."),
  actualDate: optionalDate,
  comment: optionalText,
});

/** Dépose la preuve (fichier et/ou lien) et soumet le livrable à validation. */
export async function submitDeliverable(deliverableId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const deliverable = await db.ptbaDeliverable.findUnique({ where: { id: deliverableId } });
  if (!deliverable) return { error: "Livrable introuvable." };
  const loaded = await loadActivity(deliverable.activityId);
  if ("error" in loaded) return { error: loaded.error };
  const { activity } = loaded;
  if (!canSubmitDeliverable(user, activity.roles, deliverable)) return { error: "Vous n’avez pas le droit de soumettre ce livrable." };
  if (deliverable.status !== "A_PRODUIRE" && deliverable.status !== "A_CORRIGER") {
    return { error: `Ce livrable est déjà ${PTBA_DELIVERABLE_STATUS_LABELS[deliverable.status].toLowerCase()}.` };
  }
  const parsed = submitSchema.safeParse(fields(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const upload = await optionalUpload(formData, activity.id);
  if ("error" in upload) return { error: upload.error };
  const link = parsed.data.link ?? deliverable.link;
  if (!upload.stored && !link && !deliverable.storageKey) {
    return { error: "Joignez la preuve : un fichier ou un lien." };
  }

  try {
    await db.ptbaDeliverable.update({
      where: { id: deliverableId },
      data: {
        ...(upload.stored ?? {}),
        link,
        actualDate: parsed.data.actualDate ?? today(),
        comment: parsed.data.comment,
        status: "SOUMIS",
        submittedAt: new Date(),
        submittedById: user.id,
        validatedAt: null,
        validatedById: null,
      },
    });
  } catch (error) {
    if (upload.stored) await deleteStoredFile(upload.stored.storageKey).catch(() => {});
    throw error;
  }
  // L'ancienne preuve remplacée n'est plus servie : le fichier est retiré.
  if (upload.stored && deliverable.storageKey) await deleteStoredFile(deliverable.storageKey).catch(() => {});

  await audit({
    actor: user,
    action: "UPDATE",
    entity: ENTITY,
    entityId: activity.id,
    entityLabel: label(activity),
    field: `Livrable « ${deliverable.title} » : statut`,
    oldValue: PTBA_DELIVERABLE_STATUS_LABELS[deliverable.status],
    newValue: `${PTBA_DELIVERABLE_STATUS_LABELS.SOUMIS}${upload.stored ? ` — fichier ${upload.stored.fileName}` : ""}${link ? ` — lien ${link}` : ""}`,
  });

  // Validateur désigné : celui du livrable, à défaut celui de l'activité, à défaut les valideurs PTBA.
  const designated = designatedValidator(activity.roles, { ...deliverable, submittedById: user.id });
  const validators = designated
    ? [designated]
    : (await db.user.findMany({ where: { active: true, profile: { in: ["ADMIN", "DIRECTION"] } }, select: { id: true } })).map((u) => u.id);
  await notifyUsers(validators.filter((id) => id !== user.id && id !== deliverable.producerId), {
    level: "ALERTE",
    category: "LIVRABLE_PTBA_A_VALIDER",
    title: `Livrable PTBA à valider : ${deliverable.title}`,
    body: `Activité ${activity.code} — soumis par ${displayName(user)}.`,
    link: `/ptba/${activity.id}#livrables`,
    dedupeKey: `ptba-livrable-a-valider:${deliverableId}:${Date.now()}`,
  });
  refresh(activity.id);
  return { success: "Livrable soumis à validation." };
}

/** Valide un livrable soumis, ou le renvoie en correction avec un commentaire obligatoire. */
export async function reviewDeliverable(
  deliverableId: string,
  decision: "VALIDE" | "A_CORRIGER",
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const deliverable = await db.ptbaDeliverable.findUnique({ where: { id: deliverableId } });
  if (!deliverable) return { error: "Livrable introuvable." };
  const loaded = await loadActivity(deliverable.activityId);
  if ("error" in loaded) return { error: loaded.error };
  const { activity } = loaded;
  if (!canReviewDeliverable(user, activity.roles, deliverable)) {
    return { error: "Vous ne pouvez pas statuer sur ce livrable : seul son validateur désigné, distinct de la personne qui l’a soumis, le peut." };
  }
  const comment = String(formData.get("comment") ?? "").trim() || null;
  if (decision === "A_CORRIGER" && !comment) return { fieldErrors: { comment: ["Précisez les corrections attendues."] } };

  await db.ptbaDeliverable.update({
    where: { id: deliverableId },
    data:
      decision === "VALIDE"
        ? { status: "VALIDE", validatedAt: new Date(), validatedById: user.id, comment: comment ?? deliverable.comment }
        : { status: "A_CORRIGER", comment },
  });
  await audit({
    actor: user,
    action: "UPDATE",
    entity: ENTITY,
    entityId: activity.id,
    entityLabel: label(activity),
    field: `Livrable « ${deliverable.title} » : statut`,
    oldValue: PTBA_DELIVERABLE_STATUS_LABELS.SOUMIS,
    newValue: `${PTBA_DELIVERABLE_STATUS_LABELS[decision]}${comment ? ` — ${comment}` : ""}`,
  });
  await notifyUsers([deliverable.submittedById, deliverable.producerId], {
    level: decision === "VALIDE" ? "INFO" : "ALERTE",
    category: decision === "VALIDE" ? "LIVRABLE_PTBA_VALIDE" : "LIVRABLE_PTBA_A_CORRIGER",
    title: `Livrable ${decision === "VALIDE" ? "validé" : "à corriger"} : ${deliverable.title}`,
    body: comment ?? `Activité ${activity.code}.`,
    link: `/ptba/${activity.id}#livrables`,
    dedupeKey: `ptba-livrable-revue:${deliverableId}:${Date.now()}`,
  });
  refresh(activity.id);
  return { success: decision === "VALIDE" ? "Livrable validé." : "Livrable renvoyé en correction." };
}

// ─── Préalables ──────────────────────────────────────────────────────────────

const prerequisiteSchema = z.object({
  description: z.string().trim().min(3, "Description requise."),
  categoryId: optionalId,
  ownerId: optionalId,
  expectedDate: optionalDate,
  blocking: z
    .string()
    .optional()
    .transform((v) => v === "on"),
});

export async function savePrerequisite(
  activityId: string,
  prerequisiteId: string | null,
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const loaded = await loadActivity(activityId);
  if ("error" in loaded) return { error: loaded.error };
  const { activity } = loaded;
  if (!canManageExecution(user, activity.roles)) return { error: "Vous n’avez pas le droit de modifier les préalables de cette activité." };
  const parsed = prerequisiteSchema.safeParse(fields(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const data = parsed.data;
  if (!data.categoryId) return { fieldErrors: { categoryId: ["Catégorie requise."] } };

  if (prerequisiteId) {
    const before = await db.ptbaPrerequisite.findUnique({ where: { id: prerequisiteId } });
    if (!before || before.activityId !== activityId) return { error: "Préalable introuvable." };
    await db.ptbaPrerequisite.update({ where: { id: prerequisiteId }, data });
  } else {
    const last = await db.ptbaPrerequisite.aggregate({ where: { activityId }, _max: { rank: true } });
    await db.ptbaPrerequisite.create({ data: { ...data, activityId, rank: (last._max.rank ?? 0) + 1 } });
  }
  await audit({
    actor: user,
    action: "UPDATE",
    entity: ENTITY,
    entityId: activityId,
    entityLabel: label(activity),
    field: prerequisiteId ? "Préalable modifié" : "Préalable ajouté",
    newValue: `${data.description}${data.blocking ? " (bloquant)" : ""}`,
  });
  if (data.ownerId && data.ownerId !== user.id) {
    await notifyUsers([data.ownerId], {
      level: data.blocking ? "ALERTE" : "INFO",
      category: "DILIGENCE_PTBA_PREALABLE",
      title: `Préalable à lever : ${activity.code}`,
      body: `${data.description} — attendu le ${day(data.expectedDate)}.`,
      link: `/ptba/${activityId}#prealables`,
      dedupeKey: `ptba-prealable:${activityId}:${data.description.slice(0, 60)}:${data.ownerId}`,
    });
  }
  refresh(activityId);
  return { success: prerequisiteId ? "Préalable mis à jour." : "Préalable ajouté." };
}

const prerequisiteStatusSchema = z.object({
  status: z.enum(PtbaPrerequisiteStatus, { error: "Statut requis." }),
  comment: optionalText,
});

/** Mise à jour du statut d'un préalable, avec commentaire et pièce justificative facultative. */
export async function updatePrerequisiteStatus(prerequisiteId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const prerequisite = await db.ptbaPrerequisite.findUnique({ where: { id: prerequisiteId } });
  if (!prerequisite) return { error: "Préalable introuvable." };
  const loaded = await loadActivity(prerequisite.activityId);
  if ("error" in loaded) return { error: loaded.error };
  const { activity } = loaded;
  if (!canUpdatePrerequisite(user, activity.roles, prerequisite)) return { error: "Vous n’avez pas le droit de mettre à jour ce préalable." };
  const parsed = prerequisiteStatusSchema.safeParse(fields(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const upload = await optionalUpload(formData, activity.id);
  if ("error" in upload) return { error: upload.error };

  await db.ptbaPrerequisite.update({
    where: { id: prerequisiteId },
    data: { status: parsed.data.status, comment: parsed.data.comment ?? prerequisite.comment, ...(upload.stored ?? {}) },
  });
  if (upload.stored && prerequisite.storageKey) await deleteStoredFile(prerequisite.storageKey).catch(() => {});
  await audit({
    actor: user,
    action: "UPDATE",
    entity: ENTITY,
    entityId: activity.id,
    entityLabel: label(activity),
    field: `Préalable « ${prerequisite.description.slice(0, 80)} » : statut`,
    oldValue: PTBA_PREREQUISITE_STATUS_LABELS[prerequisite.status],
    newValue: `${PTBA_PREREQUISITE_STATUS_LABELS[parsed.data.status]}${parsed.data.comment ? ` — ${parsed.data.comment}` : ""}${upload.stored ? ` — pièce ${upload.stored.fileName}` : ""}`,
  });
  refresh(activity.id);
  return { success: "Préalable mis à jour." };
}

export async function deletePrerequisite(prerequisiteId: string) {
  const user = await requireUser();
  const prerequisite = await db.ptbaPrerequisite.findUnique({ where: { id: prerequisiteId } });
  if (!prerequisite) return;
  const loaded = await loadActivity(prerequisite.activityId);
  if ("error" in loaded) return;
  const { activity } = loaded;
  if (!canManageExecution(user, activity.roles)) return;
  await db.ptbaPrerequisite.delete({ where: { id: prerequisiteId } });
  if (prerequisite.storageKey) await deleteStoredFile(prerequisite.storageKey).catch(() => {});
  await audit({
    actor: user,
    action: "UPDATE",
    entity: ENTITY,
    entityId: activity.id,
    entityLabel: label(activity),
    field: "Préalable supprimé",
    oldValue: prerequisite.description,
  });
  refresh(activity.id);
}

// ─── Budget ──────────────────────────────────────────────────────────────────

const money = (raw: string | undefined) => {
  const text = (raw ?? "").replace(/\s/g, "").replace(",", ".");
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) / 100 : Number.NaN;
};

/**
 * Budget prévu par nature (ventilation trimestrielle facultative : si elle est saisie, sa somme
 * doit égaler le prévu) et montants engagés et payés hors projets, avec leur source.
 */
export async function saveBudget(activityId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requirePermission("ptba.manage");
  const loaded = await loadActivity(activityId);
  if ("error" in loaded) return { error: loaded.error };
  const { activity } = loaded;
  const values = fields(formData);
  const natures = await db.refItem.findMany({ where: { kind: "PTBA_BUDGET_NATURE" }, orderBy: { sortOrder: "asc" } });
  const existing = await db.ptbaBudgetLine.findMany({ where: { activityId } });
  const errors: Record<string, string[]> = {};
  type Line = { natureId: string; planned: number; q: (number | null)[]; source: string | null };
  const lines: Line[] = [];

  for (const nature of natures) {
    const prefix = `n_${nature.id}`;
    if (!(`${prefix}_planned` in values)) continue;
    const planned = money(values[`${prefix}_planned`]) ?? 0;
    const q = [1, 2, 3, 4].map((i) => money(values[`${prefix}_q${i}`]));
    if (Number.isNaN(planned) || q.some((v) => Number.isNaN(v))) {
      errors[`${prefix}_planned`] = [`${nature.label} : montant invalide.`];
      continue;
    }
    const split = q.filter((v): v is number => v !== null);
    if (split.length > 0 && Math.abs(split.reduce((a, b) => a + b, 0) - planned) >= 0.01) {
      errors[`${prefix}_planned`] = [`${nature.label} : la ventilation trimestrielle doit totaliser le montant prévu.`];
      continue;
    }
    lines.push({ natureId: nature.id, planned, q, source: values[`${prefix}_source`]?.trim() || null });
  }
  const committed = money(values.committed) ?? 0;
  const paid = money(values.paid) ?? 0;
  if (Number.isNaN(committed)) errors.committed = ["Montant engagé invalide."];
  if (Number.isNaN(paid)) errors.paid = ["Montant payé invalide."];
  if (Object.keys(errors).length > 0) return { fieldErrors: errors };

  const spendingSource = values.spendingSource?.trim() || null;
  const spendingChanged =
    committed !== Number(activity.committed) || paid !== Number(activity.paid) || spendingSource !== activity.spendingSource;
  const changes: { field: string; oldValue: string; newValue: string }[] = [];

  await db.$transaction(async (tx) => {
    for (const line of lines) {
      const before = existing.find((e) => e.natureId === line.natureId);
      const natureLabel = natures.find((n) => n.id === line.natureId)!.label;
      const [q1, q2, q3, q4] = line.q;
      const empty = line.planned === 0 && line.q.every((v) => v === null);
      if (empty) {
        if (before) {
          await tx.ptbaBudgetLine.delete({ where: { id: before.id } });
          changes.push({ field: `Budget prévu — ${natureLabel}`, oldValue: String(Number(before.planned)), newValue: "0" });
        }
        continue;
      }
      const same =
        before &&
        Number(before.planned) === line.planned &&
        [before.q1, before.q2, before.q3, before.q4].every((v, i) => (v === null ? null : Number(v)) === line.q[i]) &&
        before.source === line.source;
      if (same) continue;
      await tx.ptbaBudgetLine.upsert({
        where: { activityId_natureId: { activityId, natureId: line.natureId } },
        update: { planned: line.planned, q1, q2, q3, q4, source: line.source },
        create: { activityId, natureId: line.natureId, planned: line.planned, q1, q2, q3, q4, source: line.source },
      });
      const split = line.q.some((v) => v !== null) ? ` (T1 ${q1 ?? 0} · T2 ${q2 ?? 0} · T3 ${q3 ?? 0} · T4 ${q4 ?? 0})` : "";
      changes.push({
        field: `Budget prévu — ${natureLabel}`,
        oldValue: before ? String(Number(before.planned)) : "0",
        newValue: `${line.planned}${split}${line.source ? ` — source : ${line.source}` : ""}`,
      });
    }
    if (spendingChanged) {
      await tx.ptbaActivity.update({
        where: { id: activityId },
        data: { committed, paid, spendingSource, spendingUpdatedAt: new Date(), spendingUpdatedById: user.id },
      });
      changes.push({
        field: "Engagé / payé hors projets",
        oldValue: `${Number(activity.committed)} / ${Number(activity.paid)}${activity.spendingSource ? ` — ${activity.spendingSource}` : ""}`,
        newValue: `${committed} / ${paid}${spendingSource ? ` — source : ${spendingSource}` : ""}`,
      });
    }
  });
  for (const change of changes) {
    await audit({ actor: user, action: "UPDATE", entity: ENTITY, entityId: activityId, entityLabel: label(activity), ...change });
  }
  refresh(activityId);
  revalidatePath("/ptba");
  return { success: changes.length ? "Budget enregistré." : "Aucune modification." };
}
