"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { recordAccessDenied, requireUser, displayName } from "@/lib/auth/session";
import { canViewProject } from "@/lib/auth/permissions";
import { audit, auditChanges } from "@/lib/audit";
import { notifyUsers } from "@/lib/diligences";
import {
  INCIDENT_SEVERITY_LABELS,
  INCIDENT_STATUS_LABELS,
  INCIDENT_TRANSITIONS,
  availableIncidentTransitions,
  incidentRoles,
  nextIncidentCode,
  projectManagers,
} from "@/lib/incidents";
import { IncidentSeverity, type IncidentStatus } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import type { FormState } from "@/components/ui";

const optionalId = z
  .string()
  .optional()
  .transform((v) => (v ? v : null));
const optionalText = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : null));
const occurredAt = z
  .string()
  .min(1, "Date et heure de survenue requises.")
  .transform((v) => new Date(v))
  .refine((d) => !Number.isNaN(d.getTime()), "Date invalide.")
  // Une minute de marge pour l'écart d'horloge du poste.
  .refine((d) => d.getTime() <= Date.now() + 60_000, "Un incident ne peut pas survenir dans le futur.");

const declareSchema = z.object({
  title: z.string().trim().min(3, "Intitulé requis."),
  description: z.string().trim().min(10, "Décrivez ce qui s’est passé (10 caractères au moins)."),
  occurredAt,
  severity: z.enum(IncidentSeverity),
  categoryId: optionalId,
  impact: optionalText,
  immediateActions: optionalText,
  riskId: optionalId,
  ownerId: optionalId,
});

/** Champs d'analyse, ouverts aussi au responsable du traitement. */
const analysisSchema = z.object({
  impact: optionalText,
  immediateActions: optionalText,
  rootCause: optionalText,
});

const LABELS = {
  title: "Intitulé",
  description: "Description",
  occurredAt: "Survenu le",
  severity: "Gravité",
  category: "Catégorie",
  impact: "Conséquences",
  immediateActions: "Mesures immédiates",
  risk: "Risque lié",
  owner: "Responsable du traitement",
  rootCause: "Cause",
};

const include = { owner: true, category: true, risk: true } as const;
type Loaded = Prisma.IncidentGetPayload<{ include: typeof include }>;
const view = (i: Loaded) => ({
  title: i.title,
  description: i.description,
  occurredAt: i.occurredAt,
  severity: INCIDENT_SEVERITY_LABELS[i.severity],
  category: i.category?.label ?? null,
  impact: i.impact,
  immediateActions: i.immediateActions,
  risk: i.risk?.title ?? null,
  owner: i.owner ? displayName(i.owner) : null,
  rootCause: i.rootCause,
});

const link = (projectId: string, incidentId: string) => `/projets/${projectId}/incidents#incident-${incidentId}`;

/** Utilisateur interne qui voit le projet. Les incidents sont fermés aux externes (SF-02). */
async function projectContext(projectId: string) {
  const user = await requireUser();
  const project = await db.project.findUnique({ where: { id: projectId }, include: { members: true } });
  if (!project || !canViewProject(user, project)) return { error: "Projet introuvable." } as const;
  return { user, project } as const;
}

async function incidentContext(projectId: string, incidentId: string) {
  const ctx = await projectContext(projectId);
  if ("error" in ctx) return { error: ctx.error } as const;
  const incident = await db.incident.findUnique({ where: { id: incidentId }, include });
  if (!incident || incident.projectId !== projectId) return { error: "Incident introuvable." } as const;
  return { ...ctx, incident, roles: incidentRoles(ctx.user, incident, ctx.project) } as const;
}

/** Vérifie que le responsable choisi est un membre interne et actif du projet. */
async function checkOwner(ownerId: string | null, projectId: string) {
  if (!ownerId) return null;
  const member = await db.projectMember.findUnique({
    where: { projectId_userId: { projectId, userId: ownerId } },
    include: { user: { select: { profile: true, active: true } } },
  });
  if (!member || member.user.profile === "EXTERNE" || !member.user.active) {
    return "Le responsable du traitement doit être un membre interne actif du projet.";
  }
  return null;
}

/** Un incident rattaché à un risque du registre rend ce risque « avéré ». */
async function markRiskOccurred(riskId: string | null, actor: { id: string; firstName: string; lastName: string }, incidentCode: string) {
  if (!riskId) return;
  const risk = await db.risk.findUnique({ where: { id: riskId } });
  if (!risk || risk.status === "AVERE" || risk.status === "CLOS") return;
  await db.risk.update({ where: { id: riskId }, data: { status: "AVERE" } });
  await audit({
    actor,
    action: "UPDATE",
    entity: "Risque",
    entityId: riskId,
    entityLabel: risk.title,
    field: "Statut",
    oldValue: risk.status,
    newValue: `Avéré (incident ${incidentCode})`,
  });
}

/** Déclaration : ouverte à tout membre interne qui voit le projet. */
export async function declareIncident(projectId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await projectContext(projectId);
  if ("error" in ctx) return { error: ctx.error };
  const { user, project } = ctx;
  const parsed = declareSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const data = parsed.data;

  // Seul le chef de projet désigne le responsable dès la déclaration.
  const chef = incidentRoles(user, { ownerId: null }, project).chef;
  if (!chef) data.ownerId = null;
  const ownerError = await checkOwner(data.ownerId, projectId);
  if (ownerError) return { fieldErrors: { ownerId: [ownerError] } };
  if (data.riskId && !(await db.risk.count({ where: { id: data.riskId, projectId } }))) {
    return { fieldErrors: { riskId: ["Risque introuvable dans ce projet."] } };
  }

  // Numéro attribué au plus juste ; en cas de déclaration simultanée, on retente une fois.
  let incident;
  for (let attempt = 0; ; attempt++) {
    try {
      incident = await db.incident.create({
        data: { ...data, projectId, code: await nextIncidentCode(projectId), reportedById: user.id },
      });
      break;
    } catch (error) {
      if (attempt > 0 || (error as { code?: string }).code !== "P2002") throw error;
    }
  }

  await audit({
    actor: user,
    action: "CREATE",
    entity: "Incident",
    entityId: incident.id,
    entityLabel: `${project.code} ${incident.code} — ${incident.title}`,
    newValue: `Gravité ${INCIDENT_SEVERITY_LABELS[incident.severity]}`,
  });
  await markRiskOccurred(incident.riskId, user, incident.code);

  // Le chef de projet est prévenu de tout incident, aussitôt et au niveau de sa gravité.
  await notifyUsers(
    projectManagers(project).filter((id) => id !== user.id),
    {
      level: incident.severity === "CRITIQUE" ? "CRITIQUE" : incident.severity === "MAJEURE" ? "ALERTE" : "INFO",
      category: "INCIDENT_DECLARE",
      title: `Incident ${INCIDENT_SEVERITY_LABELS[incident.severity].toLowerCase()} : ${incident.title}`,
      body: `${project.code} ${incident.code} — déclaré par ${displayName(user)}.`,
      link: link(projectId, incident.id),
      dedupeKey: `incident-declare:${incident.id}`,
    },
  );
  if (incident.ownerId && incident.ownerId !== user.id) {
    await notifyUsers([incident.ownerId], {
      level: "ALERTE",
      category: "INCIDENT_AFFECTE",
      title: `Incident à traiter : ${incident.title}`,
      body: `${project.code} ${incident.code} — vous en êtes responsable du traitement.`,
      link: link(projectId, incident.id),
      dedupeKey: `incident-affecte:${incident.id}:${incident.ownerId}`,
    });
  }

  revalidatePath(`/projets/${projectId}/incidents`);
  return { success: `Incident ${incident.code} déclaré.` };
}

/** Mise à jour : tous les champs pour le chef de projet, l'analyse pour le responsable du traitement. */
export async function updateIncident(projectId: string, incidentId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await incidentContext(projectId, incidentId);
  if ("error" in ctx) return { error: ctx.error };
  const { user, project, incident, roles } = ctx;
  if (!roles.chef && !roles.traitement) {
    await recordAccessDenied(user, "Modification d’incident réservée au chef de projet et au responsable du traitement");
    return { error: "Vous ne pouvez pas modifier cet incident." };
  }
  if (incident.status === "CLOS") return { error: "Incident clos : rouvrez-le pour le modifier." };

  let data: Prisma.IncidentUncheckedUpdateInput;
  if (roles.chef) {
    const parsed = declareSchema.extend({ rootCause: optionalText }).safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
    const ownerError = await checkOwner(parsed.data.ownerId, projectId);
    if (ownerError) return { fieldErrors: { ownerId: [ownerError] } };
    if (parsed.data.riskId && !(await db.risk.count({ where: { id: parsed.data.riskId, projectId } }))) {
      return { fieldErrors: { riskId: ["Risque introuvable dans ce projet."] } };
    }
    data = parsed.data;
  } else {
    const parsed = analysisSchema.safeParse(Object.fromEntries(formData));
    if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
    data = parsed.data;
  }

  const after = await db.incident.update({ where: { id: incidentId }, data, include });
  const count = await auditChanges(
    { actor: user, entity: "Incident", entityId: incidentId, entityLabel: `${project.code} ${after.code} — ${after.title}` },
    view(incident),
    view(after),
    LABELS,
  );
  if (after.riskId !== incident.riskId) await markRiskOccurred(after.riskId, user, after.code);
  if (after.ownerId && after.ownerId !== incident.ownerId && after.ownerId !== user.id) {
    await notifyUsers([after.ownerId], {
      level: "ALERTE",
      category: "INCIDENT_AFFECTE",
      title: `Incident à traiter : ${after.title}`,
      body: `${project.code} ${after.code} — vous en êtes responsable du traitement.`,
      link: link(projectId, incidentId),
      dedupeKey: `incident-affecte:${incidentId}:${after.ownerId}`,
    });
  }
  revalidatePath(`/projets/${projectId}/incidents`);
  return { success: count ? "Incident mis à jour." : "Aucun changement." };
}

/** Circuit : prise en charge, résolution (solution obligatoire), clôture, réouverture motivée. */
export async function changeIncidentStatus(projectId: string, incidentId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await incidentContext(projectId, incidentId);
  if ("error" in ctx) return { error: ctx.error };
  const { user, project, incident } = ctx;
  const target = String(formData.get("to") ?? "") as IncidentStatus;
  const reason = String(formData.get("reason") ?? "").trim() || null;
  const transition = availableIncidentTransitions(user, incident, project).find((t) => t.to === target);
  if (!transition) {
    const exists = INCIDENT_TRANSITIONS[incident.status].some((t) => t.to === target);
    if (exists) await recordAccessDenied(user, `Action « ${target} » refusée sur l’incident ${incident.code}`);
    return { error: exists ? "Cette action ne vous est pas ouverte sur cet incident." : "Transition impossible depuis ce statut." };
  }
  if (transition.reason === "obligatoire" && !reason) {
    return { error: target === "RESOLU" ? "Décrivez la solution apportée." : "Un motif est obligatoire pour cette décision." };
  }

  const now = new Date();
  const data: Prisma.IncidentUncheckedUpdateInput = { status: target };
  // Qui prend en charge un incident sans responsable désigné en devient le responsable.
  if (target === "EN_TRAITEMENT" && !incident.ownerId) data.ownerId = user.id;
  if (target === "RESOLU") {
    data.resolution = reason;
    data.resolvedAt = now;
  }
  if (target === "CLOS") data.closedAt = now;
  if (target === "EN_TRAITEMENT" && (incident.status === "RESOLU" || incident.status === "CLOS")) {
    // Réouverture : la solution précédente ne tient plus ; elle reste dans l'historique.
    data.resolution = null;
    data.resolvedAt = null;
    data.closedAt = null;
  }
  await db.incident.update({ where: { id: incidentId }, data });
  await audit({
    actor: user,
    action: "UPDATE",
    entity: "Incident",
    entityId: incidentId,
    entityLabel: `${project.code} ${incident.code} — ${incident.title}`,
    field: "Statut",
    oldValue: INCIDENT_STATUS_LABELS[incident.status],
    newValue: reason ? `${INCIDENT_STATUS_LABELS[target]} — ${reason}` : INCIDENT_STATUS_LABELS[target],
  });

  if (target === "RESOLU") {
    await notifyUsers(
      [incident.reportedById, ...projectManagers(project)].filter((id) => id !== user.id),
      {
        level: "INFO",
        category: "INCIDENT_RESOLU",
        title: `Incident résolu : ${incident.title}`,
        body: `${project.code} ${incident.code} — ${reason}`,
        link: link(projectId, incidentId),
        dedupeKey: `incident-resolu:${incidentId}:${now.toISOString()}`,
      },
    );
  }
  if (target === "EN_TRAITEMENT" && (incident.status === "RESOLU" || incident.status === "CLOS")) {
    await notifyUsers([incident.ownerId].filter((id) => id !== user.id), {
      level: "ALERTE",
      category: "INCIDENT_ROUVERT",
      title: `Incident rouvert : ${incident.title}`,
      body: `${project.code} ${incident.code} — ${reason}`,
      link: link(projectId, incidentId),
      dedupeKey: `incident-rouvert:${incidentId}:${now.toISOString()}`,
    });
  }
  revalidatePath(`/projets/${projectId}/incidents`);
  return { success: `Incident ${INCIDENT_STATUS_LABELS[target].toLowerCase()}.` };
}

/** Rattache une diligence du projet comme action corrective (ou la détache). */
export async function setCorrectiveAction(projectId: string, incidentId: string, _: FormState, formData: FormData): Promise<FormState> {
  const ctx = await incidentContext(projectId, incidentId);
  if ("error" in ctx) return { error: ctx.error };
  const { user, project, incident, roles } = ctx;
  if (!roles.chef && !roles.traitement) return { error: "Vous ne pouvez pas modifier cet incident." };
  const diligenceId = String(formData.get("diligenceId") ?? "");
  const detach = formData.get("detach") === "1";
  const diligence = await db.diligence.findUnique({ where: { id: diligenceId } });
  if (!diligence || diligence.projectId !== projectId) return { error: "Diligence introuvable dans ce projet." };
  if (!detach && diligence.incidentId && diligence.incidentId !== incidentId) {
    return { error: "Cette diligence est déjà l’action corrective d’un autre incident." };
  }
  await db.diligence.update({ where: { id: diligenceId }, data: { incidentId: detach ? null : incidentId } });
  await audit({
    actor: user,
    action: "UPDATE",
    entity: "Incident",
    entityId: incidentId,
    entityLabel: `${project.code} ${incident.code} — ${incident.title}`,
    field: "Action corrective",
    oldValue: detach ? diligence.title : null,
    newValue: detach ? "Retirée" : diligence.title,
  });
  revalidatePath(`/projets/${projectId}/incidents`);
  return { success: detach ? "Action corrective retirée." : "Action corrective rattachée." };
}

/** Suppression : chef de projet seulement (doublon, erreur de saisie), tracée. */
export async function deleteIncident(projectId: string, incidentId: string) {
  const ctx = await incidentContext(projectId, incidentId);
  if ("error" in ctx || !ctx.roles.chef) return;
  const { user, project, incident } = ctx;
  await db.incident.delete({ where: { id: incidentId } });
  await audit({
    actor: user,
    action: "DELETE",
    entity: "Incident",
    entityId: incidentId,
    entityLabel: `${project.code} ${incident.code} — ${incident.title}`,
  });
  revalidatePath(`/projets/${projectId}/incidents`);
}
