"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { displayName, requireUser } from "@/lib/auth/session";
import { canViewProject } from "@/lib/auth/permissions";
import { audit } from "@/lib/audit";
import { notifyUsers } from "@/lib/diligences";
import {
  DELIVERABLE_STATUS_LABELS,
  DELIVERABLE_TRANSITIONS,
  availableDeliverableTransitions,
  deliverableBlockers,
  deliverableInclude,
  deliverableLocked,
  deliverableRoles,
} from "@/lib/deliverables";
import { checkValidatorChoice, committeeLabel, committeeValidators, parseValidatorChoice } from "@/lib/teams";
import { deleteStoredFile, fileTypeError, safeFileName, storageErrorMessage, storeFile } from "@/lib/storage";
import { DeliverableStatus } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import type { FormState } from "@/components/ui";

/** Charge le livrable et les droits de l'utilisateur ; les externes n'y ont pas accès (SF-02). */
async function context(deliverableId: string) {
  const user = await requireUser();
  const deliverable = await db.deliverable.findUnique({ where: { id: deliverableId }, include: deliverableInclude });
  if (!deliverable) return { error: "Livrable introuvable." as const };
  const project = await db.project.findUnique({
    where: { id: deliverable.projectId },
    select: { id: true, code: true, name: true, ownerId: true, leadId: true, directionId: true, members: { select: { userId: true, role: true } } },
  });
  if (!project || !canViewProject(user, project)) return { error: "Livrable introuvable." as const };
  return { user, deliverable, project, roles: deliverableRoles(user, deliverable, project) };
}

const refresh = (projectId: string, diligenceId?: string | null) => {
  revalidatePath(`/projets/${projectId}/livrables`);
  if (diligenceId) revalidatePath(`/projets/${projectId}/diligences/${diligenceId}`);
  revalidatePath("/mes-actions");
};

type Context = Exclude<Awaited<ReturnType<typeof context>>, { error: string }>;

/** Destinataires d'une soumission : validateur désigné, membres habilités du comité, sinon chef de projet. */
function validatorsOf({ deliverable, project }: Context) {
  if (deliverable.validatorId) return [deliverable.validatorId];
  if (deliverable.validatorTeam) return committeeValidators(deliverable.validatorTeam.members, deliverable.ownerId);
  return [project.leadId, project.ownerId].filter((id): id is string => !!id && id !== deliverable.ownerId);
}

/** Fait avancer le livrable dans son circuit ; chaque décision est motivée quand le circuit l'exige. */
export async function changeDeliverableStatus(deliverableId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await context(deliverableId);
  if ("error" in ctx) return { error: ctx.error };
  const target = String(formData.get("to") ?? "") as DeliverableStatus;
  const reason = String(formData.get("reason") ?? "").trim() || null;
  const transition = availableDeliverableTransitions(ctx.user, ctx.deliverable, ctx.project).find((t) => t.to === target);
  if (!transition) {
    const exists = DELIVERABLE_TRANSITIONS[ctx.deliverable.status].some((t) => t.to === target);
    return { error: exists ? "Cette action ne vous est pas ouverte sur ce livrable." : "Transition impossible depuis ce statut." };
  }
  if (transition.reason === "obligatoire" && !reason) return { error: "Un motif est obligatoire pour cette décision." };
  if (target === "LIVRE") {
    const blockers = deliverableBlockers(ctx.deliverable);
    if (blockers.length) return { error: `Soumission impossible : ${blockers.join(" ")}` };
  }

  const now = new Date();
  const data: Prisma.DeliverableUncheckedUpdateInput = { status: target };
  if (target === "LIVRE") {
    data.submittedAt = now;
    data.actualDate = ctx.deliverable.actualDate ?? new Date(now.toISOString().slice(0, 10));
    data.reviewComment = null;
  }
  if (target === "VALIDE") {
    data.validatedAt = now;
    data.validatedById = ctx.user.id;
    if (reason) data.reviewComment = reason;
  }
  if (target === "A_CORRIGER" || target === "ANNULE" || target === "PREVU") data.reviewComment = reason;
  if (ctx.deliverable.status === "VALIDE") {
    // Réouverture : la validation précédente tombe, le document redevient modifiable
    data.validatedAt = null;
    data.validatedById = null;
    data.reviewComment = reason;
  }
  await db.deliverable.update({ where: { id: deliverableId }, data });
  await audit({
    actor: ctx.user,
    action: "UPDATE",
    entity: "Livrable",
    entityId: deliverableId,
    entityLabel: ctx.deliverable.name,
    field: "Statut",
    oldValue: DELIVERABLE_STATUS_LABELS[ctx.deliverable.status],
    newValue: reason ? `${DELIVERABLE_STATUS_LABELS[target]} — ${reason}` : DELIVERABLE_STATUS_LABELS[target],
  });

  const link = `/projets/${ctx.project.id}/livrables#livrable-${deliverableId}`;
  const lead = [ctx.project.leadId, ctx.project.ownerId];
  const name = ctx.deliverable.name;
  if (target === "LIVRE") {
    await notifyUsers(validatorsOf(ctx), {
      level: "ALERTE",
      category: "LIVRABLE_A_VALIDER",
      title: `Livrable à valider : ${name}`,
      body: `${ctx.project.code} — soumis par ${displayName(ctx.user)}${ctx.deliverable.document ? `, document « ${ctx.deliverable.document.title} » v${ctx.deliverable.document.version}` : ""}.`,
      link,
      dedupeKey: `livrable-a-valider:${deliverableId}:${now.getTime()}`,
    });
  }
  if (target === "A_CORRIGER") {
    await notifyUsers([ctx.deliverable.ownerId, ...lead], {
      level: "ALERTE",
      category: "LIVRABLE_A_CORRIGER",
      title: `Livrable retourné pour correction : ${name}`,
      body: reason ?? undefined,
      link,
      dedupeKey: `livrable-a-corriger:${deliverableId}:${now.getTime()}`,
    });
  }
  if (target === "VALIDE") {
    await notifyUsers([ctx.deliverable.ownerId, ...lead], {
      level: "INFO",
      category: "LIVRABLE_VALIDE",
      title: `Livrable validé : ${name}`,
      body: `Validé par ${displayName(ctx.user)}.`,
      link,
      dedupeKey: `livrable-valide:${deliverableId}:${now.getTime()}`,
    });
    if (ctx.deliverable.diligence) {
      const diligence = await db.diligence.findUnique({ where: { id: ctx.deliverable.diligence.id }, select: { ownerId: true } });
      await notifyUsers([diligence?.ownerId], {
        level: "INFO",
        category: "DILIGENCE_LIVRABLE_VALIDE",
        title: `Livrable attendu validé : ${name}`,
        body: `Diligence « ${ctx.deliverable.diligence.title} ».`,
        link: `/projets/${ctx.project.id}/diligences/${ctx.deliverable.diligence.id}`,
        dedupeKey: `diligence-livrable-valide:${deliverableId}:${now.getTime()}`,
      });
    }
  }
  if (ctx.deliverable.status === "VALIDE" && target === "EN_COURS") {
    await notifyUsers([ctx.deliverable.ownerId, ...validatorsOf(ctx)], {
      level: "ALERTE",
      category: "LIVRABLE_ROUVERT",
      title: `Livrable rouvert : ${name}`,
      body: reason ?? undefined,
      link,
      dedupeKey: `livrable-rouvert:${deliverableId}:${now.getTime()}`,
    });
  }
  refresh(ctx.project.id, ctx.deliverable.diligenceId);
  return { success: `Statut mis à jour : ${DELIVERABLE_STATUS_LABELS[target]}.` };
}

/** Désigne le validateur (personne interne ou comité). Réservé au chef de projet, hors livrable verrouillé. */
export async function setDeliverableValidator(deliverableId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await context(deliverableId);
  if ("error" in ctx) return { error: ctx.error };
  if (!ctx.roles.lead) return { error: "Seul le chef de projet désigne le validateur." };
  if (deliverableLocked(ctx.deliverable.status)) {
    return { error: "Livrable soumis ou validé : son validateur ne change plus sans réouverture." };
  }
  const choice = parseValidatorChoice(formData.get("validatorId"));
  const checked = await checkValidatorChoice(choice, ctx.deliverable.ownerId);
  if ("error" in checked) return { error: checked.error };
  await db.deliverable.update({ where: { id: deliverableId }, data: choice });
  await audit({
    actor: ctx.user,
    action: "UPDATE",
    entity: "Livrable",
    entityId: deliverableId,
    entityLabel: ctx.deliverable.name,
    field: "Validateur",
    oldValue: ctx.deliverable.validator
      ? displayName(ctx.deliverable.validator)
      : ctx.deliverable.validatorTeam
        ? committeeLabel(ctx.deliverable.validatorTeam.name)
        : "—",
    newValue: checked.label ?? "—",
  });
  refresh(ctx.project.id);
  return { success: "Validateur enregistré." };
}

/**
 * Dépose le document du livrable, ou sa nouvelle version : le responsable et le chef de projet
 * déposent sans droit d'édition sur le projet. Interdit une fois le livrable soumis ou validé.
 */
export async function uploadDeliverableDocument(deliverableId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await context(deliverableId);
  if ("error" in ctx) return { error: ctx.error };
  if (!ctx.roles.responsable && !ctx.roles.lead) return { error: "Seuls le responsable du livrable et le chef de projet déposent son document." };
  if (deliverableLocked(ctx.deliverable.status)) {
    return { error: "Livrable soumis ou validé : son document est verrouillé. Une réouverture motivée par le chef de projet est nécessaire." };
  }
  if (ctx.deliverable.status === "ANNULE") return { error: "Livrable annulé." };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Aucun fichier sélectionné." };
  const typeError = fileTypeError(file);
  if (typeError) return { error: typeError };

  const previous = ctx.deliverable.document;
  const version = previous ? previous.version + 1 : 1;
  let storageKey: string;
  try {
    storageKey = await storeFile(ctx.project.id, file);
  } catch (error) {
    console.error("Échec du dépôt du livrable", error);
    return { error: storageErrorMessage(error) };
  }
  let documentId: string;
  try {
    const document = await db.document.create({
      data: {
        projectId: ctx.project.id,
        title: previous?.title ?? ctx.deliverable.name,
        description: String(formData.get("note") ?? "").trim() || null,
        categoryId: previous?.categoryId ?? null,
        workItemId: ctx.deliverable.workItemId,
        fileName: safeFileName(file.name),
        mimeType: file.type,
        size: file.size,
        storageKey,
        version,
        previousId: previous?.id ?? null,
        uploadedById: ctx.user.id,
      },
    });
    documentId = document.id;
    await db.deliverable.update({
      where: { id: deliverableId },
      data: { documentId, ...(ctx.deliverable.status === "PREVU" ? { status: "EN_COURS" as const } : {}) },
    });
  } catch (error) {
    await deleteStoredFile(storageKey);
    console.error("Échec de l’enregistrement du livrable", error);
    return { error: "Le document n’a pas pu être enregistré. Vous pouvez réessayer." };
  }
  await audit({
    actor: ctx.user,
    action: "UPDATE",
    entity: "Livrable",
    entityId: deliverableId,
    entityLabel: ctx.deliverable.name,
    field: "Document",
    oldValue: previous ? `${previous.fileName} (v${previous.version})` : null,
    newValue: `${safeFileName(file.name)} (v${version})`,
  });
  refresh(ctx.project.id);
  return { success: `Document déposé (version ${version}).${ctx.deliverable.status === "PREVU" ? " Le livrable passe « En cours »." : ""}` };
}
