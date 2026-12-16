"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { recordAccessDenied, requireUser, displayName } from "@/lib/auth/session";
import { canViewProject, isExternal } from "@/lib/auth/permissions";
import { isInvolved } from "@/lib/external";
import { audit } from "@/lib/audit";
import {
  availableTransitions,
  canUpdateDiligence,
  contributionsFrozen,
  diligenceInclude,
  diligenceRoles,
  needsValidator,
  notifyUsers,
  refreshDiligenceProgress,
  submissionBlockers,
  weightTotal,
  type DiligenceStatusCode,
} from "@/lib/diligences";
import { deleteStoredFile, fileTypeError, safeFileName, storageErrorMessage, storeFile } from "@/lib/storage";
import type { FormState } from "@/components/ui";

const optionalText = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : null));

/**
 * Charge la diligence, son projet et les droits de l'utilisateur courant. Un externe n'agit
 * que sur une diligence où il intervient, dans un projet dont il est toujours membre (SF-02).
 */
async function context(diligenceId: string) {
  const user = await requireUser({ allowExternal: true });
  const diligence = await db.diligence.findUnique({ where: { id: diligenceId }, include: diligenceInclude });
  if (!diligence) return { error: "Diligence introuvable." as const };
  const project = await db.project.findUnique({
    where: { id: diligence.projectId },
    select: { id: true, ownerId: true, leadId: true, directionId: true, members: { select: { userId: true, role: true } } },
  });
  if (!project) return { error: "Projet introuvable." as const };
  if (isExternal(user) && !(canViewProject(user, project) && isInvolved(user.id, diligence))) {
    await recordAccessDenied(user, "Diligence hors du périmètre de l’utilisateur externe", `diligence ${diligenceId}`);
    return { error: "Diligence introuvable." as const };
  }
  return { user, diligence, project, roles: diligenceRoles(user, diligence, project) };
}

const refresh = (projectId: string, diligenceId: string) => {
  revalidatePath(`/projets/${projectId}/diligences`);
  revalidatePath(`/projets/${projectId}/diligences/${diligenceId}`);
  revalidatePath("/mes-actions");
};

const label = (user: { firstName: string; lastName: string }) => displayName(user);

// ─── Contributions ──────────────────────────────────────────────────────────

const contributionSchema = z.object({
  userId: z.string().min(1, "Intervenant requis."),
  weight: z.coerce.number().min(0, "Pondération invalide.").max(100, "Pondération invalide."),
  description: optionalText,
  dueDate: optionalText,
  required: z.coerce.boolean().optional(),
});

/** Ajoute ou met à jour une contribution. Réservé au responsable principal et au chef de projet. */
export async function saveContribution(diligenceId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await context(diligenceId);
  if ("error" in ctx) return { error: ctx.error };
  if (!ctx.roles.responsable && !ctx.roles.lead) {
    return { error: "Seuls le responsable principal et le chef de projet répartissent les contributions." };
  }
  if (contributionsFrozen(ctx.diligence.status.code)) return { error: "La diligence est en validation ou clôturée : ses contributions sont figées." };
  const parsed = contributionSchema.safeParse({
    userId: formData.get("userId") ?? "",
    weight: formData.get("weight") ?? 0,
    description: formData.get("description") ?? undefined,
    dueDate: formData.get("dueDate") ?? undefined,
    required: formData.get("required") === "on",
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { userId, weight, description, dueDate, required } = parsed.data;

  const others = ctx.diligence.contributions.filter((c) => c.userId !== userId);
  if (weightTotal([...others, { weight }]) > 100) {
    return { error: `La somme des pondérations dépasserait 100 % (déjà ${weightTotal(others)} % répartis).` };
  }

  const member = await db.user.findUnique({ where: { id: userId }, select: { firstName: true, lastName: true } });
  if (!member) return { error: "Intervenant introuvable." };

  await db.diligenceContribution.upsert({
    where: { diligenceId_userId: { diligenceId, userId } },
    update: { weight, description, required: required ?? true, dueDate: dueDate ? new Date(`${dueDate}T00:00:00Z`) : null },
    create: {
      diligenceId,
      userId,
      weight,
      description,
      required: required ?? true,
      dueDate: dueDate ? new Date(`${dueDate}T00:00:00Z`) : null,
    },
  });
  await refreshDiligenceProgress(diligenceId);
  await audit({
    actor: ctx.user,
    action: "UPDATE",
    entity: "Diligence",
    entityId: diligenceId,
    entityLabel: ctx.diligence.title,
    field: "Contribution",
    newValue: `${label(member)} — ${weight} %`,
  });
  await notifyUsers([userId], {
    level: "INFO",
    category: "DILIGENCE_AFFECTATION",
    title: `Contribution attendue : ${ctx.diligence.title}`,
    body: `${weight} % de la diligence vous sont confiés.`,
    link: `/projets/${ctx.project.id}/diligences/${diligenceId}`,
    dedupeKey: `contribution:${diligenceId}:${userId}`,
  });
  refresh(ctx.project.id, diligenceId);
  return { success: "Contribution enregistrée." };
}

/** Modifie la part d'une contribution existante, pour répartir la diligence entre intervenants. */
export async function setContributionWeight(
  diligenceId: string,
  contributionId: string,
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const ctx = await context(diligenceId);
  if ("error" in ctx) return { error: ctx.error };
  if (!ctx.roles.responsable && !ctx.roles.lead) {
    return { error: "Seuls le responsable principal et le chef de projet répartissent les contributions." };
  }
  if (contributionsFrozen(ctx.diligence.status.code)) {
    return { error: "La diligence est en validation ou clôturée : ses contributions sont figées." };
  }
  const contribution = ctx.diligence.contributions.find((c) => c.id === contributionId);
  if (!contribution) return { error: "Contribution introuvable." };

  const parsed = z.coerce.number().min(0, "Pondération invalide.").max(100, "Pondération invalide.").safeParse(formData.get("weight"));
  if (!parsed.success) return { error: "Pondération invalide : saisir une valeur entre 0 et 100." };
  const weight = parsed.data;
  const others = ctx.diligence.contributions.filter((c) => c.id !== contributionId);
  if (weightTotal([...others, { weight }]) > 100) {
    return { error: `La somme des pondérations dépasserait 100 % (déjà ${weightTotal(others)} % répartis).` };
  }

  await db.diligenceContribution.update({ where: { id: contributionId }, data: { weight } });
  const progress = await refreshDiligenceProgress(diligenceId);
  await audit({
    actor: ctx.user,
    action: "UPDATE",
    entity: "Diligence",
    entityId: diligenceId,
    entityLabel: ctx.diligence.title,
    field: `Pondération — ${label(contribution.user)}`,
    oldValue: `${Number(contribution.weight)} %`,
    newValue: `${weight} %`,
  });
  refresh(ctx.project.id, diligenceId);
  return { success: `Part enregistrée. Avancement consolidé : ${progress} %.` };
}

export async function deleteContribution(diligenceId: string, contributionId: string) {
  const ctx = await context(diligenceId);
  if ("error" in ctx) return;
  if (!ctx.roles.responsable && !ctx.roles.lead) return;
  if (contributionsFrozen(ctx.diligence.status.code)) return;
  const contribution = ctx.diligence.contributions.find((c) => c.id === contributionId);
  if (!contribution) return;

  await db.diligenceContribution.delete({ where: { id: contributionId } });
  await refreshDiligenceProgress(diligenceId);
  await audit({
    actor: ctx.user,
    action: "DELETE",
    entity: "Diligence",
    entityId: diligenceId,
    entityLabel: ctx.diligence.title,
    field: "Contribution retirée",
    oldValue: `${label(contribution.user)} — ${Number(contribution.weight)} %`,
  });
  refresh(ctx.project.id, diligenceId);
}

/** Mise à jour par l'intervenant lui-même : avancement et point de situation. */
export async function updateContribution(
  diligenceId: string,
  contributionId: string,
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const ctx = await context(diligenceId);
  if ("error" in ctx) return { error: ctx.error };
  const contribution = ctx.diligence.contributions.find((c) => c.id === contributionId);
  if (!contribution) return { error: "Contribution introuvable." };
  const mine = contribution.userId === ctx.user.id;
  if (!mine && !ctx.roles.responsable && !ctx.roles.lead) {
    return { error: "Vous ne pouvez mettre à jour que votre propre contribution." };
  }
  if (contributionsFrozen(ctx.diligence.status.code)) {
    return { error: "La diligence est en validation ou clôturée : son avancement n’est plus modifiable." };
  }

  const parsed = z
    .object({
      progress: z.coerce.number().min(0, "Avancement entre 0 et 100.").max(100, "Avancement entre 0 et 100."),
      comment: optionalText,
    })
    .safeParse({ progress: formData.get("progress") ?? 0, comment: formData.get("comment") ?? undefined });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  await db.diligenceContribution.update({
    where: { id: contributionId },
    data: {
      progress: parsed.data.progress,
      comment: parsed.data.comment,
      doneAt: parsed.data.progress >= 100 ? (contribution.doneAt ?? new Date()) : null,
    },
  });
  const progress = await refreshDiligenceProgress(diligenceId);
  await audit({
    actor: ctx.user,
    action: "UPDATE",
    entity: "Diligence",
    entityId: diligenceId,
    entityLabel: ctx.diligence.title,
    field: `Avancement — ${label(contribution.user)}`,
    oldValue: `${Number(contribution.progress)} %`,
    newValue: `${parsed.data.progress} %`,
  });
  if (parsed.data.progress >= 100 && ctx.diligence.ownerId && ctx.diligence.ownerId !== ctx.user.id) {
    await notifyUsers([ctx.diligence.ownerId], {
      level: "INFO",
      category: "DILIGENCE_CONTRIBUTION",
      title: `Contribution terminée : ${ctx.diligence.title}`,
      body: `${label(ctx.user)} a achevé sa contribution. Avancement consolidé : ${progress} %.`,
      link: `/projets/${ctx.project.id}/diligences/${diligenceId}`,
      dedupeKey: `contribution-faite:${contributionId}`,
    });
  }
  refresh(ctx.project.id, diligenceId);
  return { success: `Avancement enregistré. Avancement consolidé : ${progress} %.` };
}

// ─── Circuit de statut ──────────────────────────────────────────────────────

/** Applique une transition de statut en vérifiant qu'elle est autorisée pour cet utilisateur. */
export async function changeStatus(diligenceId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await context(diligenceId);
  if ("error" in ctx) return { error: ctx.error };

  const target = String(formData.get("to") ?? "") as DiligenceStatusCode;
  const reason = String(formData.get("reason") ?? "").trim();
  const allowed = availableTransitions(ctx.user, ctx.diligence, ctx.project);
  const transition = allowed.find((t) => t.to === target);
  if (!transition) return { error: "Cette transition n’est pas autorisée depuis le statut actuel." };
  if (transition.reason === "obligatoire" && reason.length < 3) {
    return { error: "Un motif est obligatoire pour cette décision." };
  }

  // Les conditions de soumission sont revérifiées à la validation : aucune validation implicite.
  if (target === "ACHEVEE_VALIDATION" || target === "VALIDEE") {
    const blockers = submissionBlockers(ctx.diligence);
    if (blockers.length > 0) {
      const verb = target === "VALIDEE" ? "Validation" : "Soumission";
      return { error: `${verb} impossible : ${blockers.join(" ")}` };
    }
  }

  const status = await db.refItem.findUnique({ where: { kind_code: { kind: "DILIGENCE_STATUS", code: target } } });
  if (!status) return { error: "Statut introuvable dans le référentiel." };

  const now = new Date();
  const data: Record<string, unknown> = { statusId: status.id };
  if (target === "ACHEVEE_VALIDATION") data.submittedAt = now;
  if (target === "VALIDEE") {
    data.validatedAt = now;
    data.closedAt = now;
    data.reviewComment = null;
  }
  if (target === "A_CORRIGER") {
    data.reviewComment = reason;
    data.submittedAt = null;
  }
  if (target === "SUSPENDUE") {
    data.suspendedAt = now;
    data.suspensionReason = reason;
  }
  if (target === "EN_COURS") {
    data.suspendedAt = null;
    data.suspensionReason = null;
    if (ctx.diligence.status.code === "VALIDEE" || ctx.diligence.status.code === "CLOTUREE") {
      data.validatedAt = null;
      data.closedAt = null;
    }
  }
  if (target === "CLOTUREE") data.closedAt = ctx.diligence.closedAt ?? now;
  if (target === "ANNULEE") data.closedAt = now;

  await db.diligence.update({ where: { id: diligenceId }, data });
  await audit({
    actor: ctx.user,
    action: "UPDATE",
    entity: "Diligence",
    entityId: diligenceId,
    entityLabel: ctx.diligence.title,
    field: "Statut",
    oldValue: ctx.diligence.status.label,
    newValue: reason ? `${status.label} — ${reason}` : status.label,
  });

  const link = `/projets/${ctx.project.id}/diligences/${diligenceId}`;
  if (target === "ACHEVEE_VALIDATION") {
    const validators = ctx.diligence.validatorId
      ? [ctx.diligence.validatorId]
      : [ctx.project.leadId, ctx.project.ownerId];
    await notifyUsers(validators, {
      level: "ALERTE",
      category: "DILIGENCE_A_VALIDER",
      title: `Diligence à valider : ${ctx.diligence.title}`,
      body: `Soumise par ${label(ctx.user)}.`,
      link,
      dedupeKey: `diligence-a-valider:${diligenceId}:${now.getTime()}`,
    });
  }
  if (target === "A_CORRIGER") {
    await notifyUsers([ctx.diligence.ownerId, ctx.project.leadId], {
      level: "ALERTE",
      category: "DILIGENCE_A_CORRIGER",
      title: `Diligence retournée pour correction : ${ctx.diligence.title}`,
      body: reason,
      link,
      dedupeKey: `diligence-a-corriger:${diligenceId}:${now.getTime()}`,
    });
  }
  if (target === "VALIDEE") {
    await notifyUsers([ctx.diligence.ownerId, ctx.project.leadId], {
      level: "INFO",
      category: "DILIGENCE_VALIDEE",
      title: `Diligence validée : ${ctx.diligence.title}`,
      body: `Validée par ${label(ctx.user)}.`,
      link,
      dedupeKey: `diligence-validee:${diligenceId}:${now.getTime()}`,
    });
  }
  refresh(ctx.project.id, diligenceId);
  return { success: `Statut mis à jour : ${status.label}.` };
}

/** Déclaration de retard : motif et date prévisionnelle. Ne vaut pas accord sur un nouveau délai. */
export async function declareDelay(diligenceId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await context(diligenceId);
  if ("error" in ctx) return { error: ctx.error };
  if (!canUpdateDiligence(ctx.user, ctx.diligence, ctx.project)) return { error: "Action non autorisée." };

  const parsed = z
    .object({
      delayReason: z.string().trim().min(3, "Motif requis."),
      expectedDate: z.string().trim().min(1, "Date prévisionnelle requise."),
    })
    .safeParse({ delayReason: formData.get("delayReason") ?? "", expectedDate: formData.get("expectedDate") ?? "" });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  await db.diligence.update({
    where: { id: diligenceId },
    data: { delayReason: parsed.data.delayReason, expectedDate: new Date(`${parsed.data.expectedDate}T00:00:00Z`) },
  });
  await audit({
    actor: ctx.user,
    action: "UPDATE",
    entity: "Diligence",
    entityId: diligenceId,
    entityLabel: ctx.diligence.title,
    field: "Retard déclaré",
    newValue: `${parsed.data.expectedDate} — ${parsed.data.delayReason}`,
  });
  await notifyUsers([ctx.project.leadId, ctx.project.ownerId], {
    level: "ALERTE",
    category: "DILIGENCE_RETARD_DECLARE",
    title: `Retard signalé : ${ctx.diligence.title}`,
    body: `${parsed.data.delayReason} — date prévisionnelle annoncée : ${parsed.data.expectedDate}.`,
    link: `/projets/${ctx.project.id}/diligences/${diligenceId}`,
    dedupeKey: `retard-declare:${diligenceId}:${parsed.data.expectedDate}`,
  });
  refresh(ctx.project.id, diligenceId);
  return { success: "Retard déclaré. Le chef de projet est informé ; l’échéance reste inchangée." };
}

// ─── Demandes de report d'échéance ──────────────────────────────────────────

export async function requestDeadline(diligenceId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await context(diligenceId);
  if ("error" in ctx) return { error: ctx.error };
  if (!ctx.roles.responsable && !ctx.roles.lead) {
    return { error: "Seul le responsable principal demande un report d’échéance." };
  }
  const parsed = z
    .object({
      requestedDate: z.string().trim().min(1, "Nouvelle échéance requise."),
      reason: z.string().trim().min(3, "Justification requise."),
    })
    .safeParse({ requestedDate: formData.get("requestedDate") ?? "", reason: formData.get("reason") ?? "" });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const pending = ctx.diligence.deadlineRequests.find((r) => r.status === "EN_ATTENTE");
  if (pending) return { error: "Une demande de report est déjà en attente de décision." };

  await db.diligenceDeadlineRequest.create({
    data: {
      diligenceId,
      requestedById: ctx.user.id,
      requestedDate: new Date(`${parsed.data.requestedDate}T00:00:00Z`),
      reason: parsed.data.reason,
    },
  });
  await audit({
    actor: ctx.user,
    action: "CREATE",
    entity: "Diligence",
    entityId: diligenceId,
    entityLabel: ctx.diligence.title,
    field: "Demande de report",
    newValue: `${parsed.data.requestedDate} — ${parsed.data.reason}`,
  });
  await notifyUsers([ctx.project.leadId, ctx.project.ownerId], {
    level: "ALERTE",
    category: "DILIGENCE_REPORT_DEMANDE",
    title: `Report d’échéance demandé : ${ctx.diligence.title}`,
    body: `Nouvelle échéance proposée : ${parsed.data.requestedDate}.`,
    link: `/projets/${ctx.project.id}/diligences/${diligenceId}`,
    dedupeKey: `report-demande:${diligenceId}:${parsed.data.requestedDate}`,
  });
  refresh(ctx.project.id, diligenceId);
  return { success: "Demande transmise au chef de projet." };
}

/** Décision du chef de projet sur une demande de report. */
export async function decideDeadline(diligenceId: string, requestId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await context(diligenceId);
  if ("error" in ctx) return { error: ctx.error };
  if (!ctx.roles.lead) return { error: "Seul le chef de projet décide d’un report d’échéance." };

  const request = ctx.diligence.deadlineRequests.find((r) => r.id === requestId);
  if (!request || request.status !== "EN_ATTENTE") return { error: "Demande introuvable ou déjà traitée." };

  const approve = String(formData.get("decision") ?? "") === "approuver";
  const comment = String(formData.get("decisionComment") ?? "").trim() || null;
  if (!approve && !comment) return { error: "Un motif est requis pour rejeter une demande." };

  await db.diligenceDeadlineRequest.update({
    where: { id: requestId },
    data: {
      status: approve ? "APPROUVEE" : "REJETEE",
      decidedById: ctx.user.id,
      decidedAt: new Date(),
      decisionComment: comment,
    },
  });
  if (approve) {
    await db.diligence.update({
      where: { id: diligenceId },
      data: { dueDate: request.requestedDate, delayReason: null, expectedDate: null },
    });
  }
  await audit({
    actor: ctx.user,
    action: "UPDATE",
    entity: "Diligence",
    entityId: diligenceId,
    entityLabel: ctx.diligence.title,
    field: "Demande de report",
    oldValue: ctx.diligence.dueDate ? ctx.diligence.dueDate.toISOString().slice(0, 10) : "—",
    newValue: approve ? request.requestedDate.toISOString().slice(0, 10) : `Rejetée — ${comment}`,
  });
  await notifyUsers([request.requestedById, ctx.diligence.ownerId], {
    level: "INFO",
    category: "DILIGENCE_REPORT_DECISION",
    title: `${approve ? "Report accordé" : "Report refusé"} : ${ctx.diligence.title}`,
    body: comment ?? undefined,
    link: `/projets/${ctx.project.id}/diligences/${diligenceId}`,
    dedupeKey: `report-decision:${requestId}`,
  });
  refresh(ctx.project.id, diligenceId);
  return { success: approve ? "Report accordé, l’échéance est mise à jour." : "Demande rejetée." };
}

// ─── Validateur et pièces justificatives ────────────────────────────────────

/** Désigne le validateur individuel, au moment de l'affectation (SF-06 bis). */
export async function setValidator(diligenceId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await context(diligenceId);
  if ("error" in ctx) return { error: ctx.error };
  if (!ctx.roles.lead) return { error: "Seul le chef de projet désigne le validateur." };

  const validatorId = String(formData.get("validatorId") ?? "") || null;
  if (validatorId && validatorId === ctx.diligence.ownerId) {
    return { error: "Le validateur doit être distinct du responsable principal." };
  }
  const validator = validatorId
    ? await db.user.findUnique({ where: { id: validatorId }, select: { firstName: true, lastName: true, profile: true, active: true } })
    : null;
  if (validatorId && (!validator || !validator.active)) return { error: "Validateur introuvable ou désactivé." };
  if (validator?.profile === "EXTERNE") return { error: "Un utilisateur externe ne peut pas être validateur." };
  if (!validatorId && needsValidator(ctx.diligence.owner?.profile)) {
    return { error: "Le responsable n’a pas qualité pour valider seul : un validateur doit être désigné." };
  }
  await db.diligence.update({ where: { id: diligenceId }, data: { validatorId } });
  await audit({
    actor: ctx.user,
    action: "UPDATE",
    entity: "Diligence",
    entityId: diligenceId,
    entityLabel: ctx.diligence.title,
    field: "Validateur",
    oldValue: ctx.diligence.validator ? label(ctx.diligence.validator) : "—",
    newValue: validator ? label(validator) : "—",
  });
  if (validatorId) {
    await notifyUsers([validatorId], {
      level: "INFO",
      category: "DILIGENCE_VALIDATEUR",
      title: `Vous validez la diligence : ${ctx.diligence.title}`,
      link: `/projets/${ctx.project.id}/diligences/${diligenceId}`,
      dedupeKey: `validateur:${diligenceId}:${validatorId}`,
    });
  }
  refresh(ctx.project.id, diligenceId);
  return { success: "Validateur enregistré." };
}

/** Dépôt d'une pièce justificative directement depuis la diligence. */
export async function uploadProof(diligenceId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await context(diligenceId);
  if ("error" in ctx) return { error: ctx.error };
  if (!canUpdateDiligence(ctx.user, ctx.diligence, ctx.project)) {
    return { error: "Vous n’intervenez pas sur cette diligence." };
  }

  const file = formData.get("file");
  if (!(file instanceof File)) return { error: "Aucun fichier sélectionné." };
  const typeError = fileTypeError(file);
  if (typeError) return { error: typeError };

  const title = String(formData.get("title") ?? "").trim() || safeFileName(file.name);

  let storageKey: string;
  try {
    storageKey = await storeFile(ctx.project.id, file);
  } catch (error) {
    console.error("Échec du dépôt de justificatif", error);
    return { error: storageErrorMessage(error) };
  }

  try {
    const document = await db.document.create({
      data: {
        projectId: ctx.project.id,
        diligenceId,
        title,
        fileName: safeFileName(file.name),
        mimeType: file.type,
        size: file.size,
        storageKey,
        uploadedById: ctx.user.id,
      },
    });
    await audit({
      actor: ctx.user,
      action: "CREATE",
      entity: "Document",
      entityId: document.id,
      entityLabel: `${title} (diligence : ${ctx.diligence.title})`,
      newValue: document.fileName,
    });
  } catch (error) {
    await deleteStoredFile(storageKey);
    console.error("Échec de l’enregistrement du justificatif", error);
    return { error: "Le justificatif n’a pas pu être enregistré. Vous pouvez réessayer." };
  }
  refresh(ctx.project.id, diligenceId);
  return { success: `Justificatif « ${title} » déposé.` };
}
