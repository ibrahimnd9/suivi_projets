import "server-only";
import { db } from "@/lib/db";
import { canEditProject, isExternal } from "@/lib/auth/permissions";
import type { IncidentStatus, Profile } from "@/generated/prisma/enums";

export * from "@/lib/incident-labels";

/**
 * Circuit d'un incident (SF-10) :
 * Ouvert → En traitement → Résolu → Clos ; un incident résolu ou clos peut être rouvert.
 * - le responsable du traitement et le chef de projet le prennent en charge et le résolvent
 *   (la solution apportée est obligatoire) ;
 * - seul le chef de projet clôt, rouvre (motif obligatoire) ou supprime.
 */
export type IncidentActor = "traitement" | "chef";

export type IncidentTransition = { to: IncidentStatus; label: string; by: IncidentActor[]; reason?: "obligatoire"; prompt?: string };

const RESOLVE = { to: "RESOLU", label: "Déclarer résolu", by: ["traitement", "chef"], reason: "obligatoire", prompt: "Solution apportée (obligatoire)" } as const satisfies IncidentTransition;

export const INCIDENT_TRANSITIONS: Record<IncidentStatus, IncidentTransition[]> = {
  OUVERT: [
    { to: "EN_TRAITEMENT", label: "Prendre en charge", by: ["traitement", "chef"] },
    { ...RESOLVE, by: [...RESOLVE.by] },
  ],
  EN_TRAITEMENT: [{ ...RESOLVE, by: [...RESOLVE.by] }],
  RESOLU: [
    { to: "CLOS", label: "Clore", by: ["chef"] },
    { to: "EN_TRAITEMENT", label: "Rouvrir", by: ["chef"], reason: "obligatoire" },
  ],
  CLOS: [{ to: "EN_TRAITEMENT", label: "Rouvrir", by: ["chef"], reason: "obligatoire" }],
};

type Viewer = { id: string; profile: Profile; directionId: string | null };
type ProjectContext = { ownerId: string | null; leadId: string | null; directionId: string | null };

export function incidentRoles(user: Viewer, incident: { ownerId: string | null }, project: ProjectContext) {
  const chef = canEditProject(user, project);
  const traitement = !isExternal(user) && incident.ownerId === user.id;
  return { chef, traitement };
}

export function availableIncidentTransitions(user: Viewer, incident: { ownerId: string | null; status: IncidentStatus }, project: ProjectContext) {
  const roles = incidentRoles(user, incident, project);
  return INCIDENT_TRANSITIONS[incident.status].filter((t) => t.by.some((actor) => roles[actor]));
}

/** Numéro suivant du projet : INC-001, INC-002… */
export async function nextIncidentCode(projectId: string) {
  const last = await db.incident.findFirst({ where: { projectId }, orderBy: { code: "desc" }, select: { code: true } });
  const n = last ? Number(last.code.replace(/\D/g, "")) + 1 : 1;
  return `INC-${String(n).padStart(3, "0")}`;
}

/** Destinataires de la gestion du projet : responsable et chef de projet. */
export function projectManagers(project: ProjectContext) {
  return [project.ownerId, project.leadId].filter((id): id is string => !!id);
}
