import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { DeliverableStatus, Profile } from "@/generated/prisma/enums";
export { DELIVERABLE_STATUS_LABELS, DELIVERABLE_STATUS_TONES } from "@/lib/deliverable-labels";
import { db } from "@/lib/db";
import { isProjectLead, needsValidator } from "@/lib/diligences";
import { committeeValidators } from "@/lib/teams";

/** Soumis ou validé : le document et le validateur ne changent plus sans réouverture motivée. */
export const deliverableLocked = (status: DeliverableStatus) => status === "LIVRE" || status === "VALIDE";

/** Statuts qui laissent une diligence en attente de ce livrable (SF-06). */
export const deliverablePending = (status: DeliverableStatus) => status !== "VALIDE" && status !== "ANNULE";

type Actor = "responsable" | "validateur" | "chef";
export type DeliverableTransition = { to: DeliverableStatus; label: string; by: Actor[]; reason?: "obligatoire" };

/** Circuit de validation des livrables (SF-07), calqué sur celui des diligences. */
export const DELIVERABLE_TRANSITIONS: Record<DeliverableStatus, DeliverableTransition[]> = {
  PREVU: [
    { to: "EN_COURS", label: "Démarrer", by: ["responsable", "chef"] },
    { to: "LIVRE", label: "Soumettre à validation", by: ["responsable", "chef"] },
    { to: "ANNULE", label: "Annuler", by: ["chef"], reason: "obligatoire" },
  ],
  EN_COURS: [
    { to: "LIVRE", label: "Soumettre à validation", by: ["responsable", "chef"] },
    { to: "ANNULE", label: "Annuler", by: ["chef"], reason: "obligatoire" },
  ],
  A_CORRIGER: [
    { to: "LIVRE", label: "Soumettre à nouveau", by: ["responsable", "chef"] },
    { to: "ANNULE", label: "Annuler", by: ["chef"], reason: "obligatoire" },
  ],
  LIVRE: [
    { to: "VALIDE", label: "Valider", by: ["validateur"] },
    { to: "A_CORRIGER", label: "Retourner à corriger", by: ["validateur"], reason: "obligatoire" },
  ],
  VALIDE: [{ to: "EN_COURS", label: "Rouvrir", by: ["chef"], reason: "obligatoire" }],
  ANNULE: [{ to: "PREVU", label: "Réactiver", by: ["chef"], reason: "obligatoire" }],
};

export const deliverableInclude = {
  owner: true,
  workItem: true,
  document: true,
  validator: true,
  validatedBy: true,
  validatorTeam: { include: { members: { include: { user: true } } } },
  diligence: { select: { id: true, title: true } },
} satisfies Prisma.DeliverableInclude;

export type DeliverableDetail = Prisma.DeliverableGetPayload<{ include: typeof deliverableInclude }>;

type Viewer = { id: string; profile: Profile; directionId: string | null };
type ProjectContext = { ownerId: string | null; leadId: string | null; directionId: string | null };

/**
 * Rôles sur un livrable. Le validateur est la personne désignée, ou tout membre habilité du
 * comité ; sans désignation, un responsable de rang suffisant valide lui-même, sinon le chef
 * de projet. Le responsable ne valide jamais son propre livrable quand un validateur est requis.
 */
export function deliverableRoles(user: Viewer, deliverable: DeliverableDetail, project: ProjectContext) {
  const lead = isProjectLead(user, project);
  const responsable = deliverable.ownerId === user.id;
  const validateur = deliverable.validatorId
    ? deliverable.validatorId === user.id || user.profile === "ADMIN"
    : deliverable.validatorTeam
      ? (deliverable.validatorTeam.active && committeeValidators(deliverable.validatorTeam.members, deliverable.ownerId).includes(user.id)) ||
        user.profile === "ADMIN"
      : responsable
        ? !needsValidator(deliverable.owner?.profile)
        : lead;
  return { lead, responsable, validateur };
}

export function availableDeliverableTransitions(user: Viewer, deliverable: DeliverableDetail, project: ProjectContext) {
  const roles = deliverableRoles(user, deliverable, project);
  return DELIVERABLE_TRANSITIONS[deliverable.status].filter((t) =>
    t.by.some((actor) => (actor === "responsable" ? roles.responsable || roles.lead : actor === "validateur" ? roles.validateur : roles.lead)),
  );
}

/** Conditions de soumission : un document déposé et, si le responsable n'a pas qualité, un validateur. */
export function deliverableBlockers(deliverable: DeliverableDetail): string[] {
  const blockers: string[] = [];
  if (!deliverable.documentId) blockers.push("Aucun document n’est déposé pour ce livrable.");
  if (deliverable.validatorTeam) {
    if (!deliverable.validatorTeam.active) blockers.push(`Le comité valideur « ${deliverable.validatorTeam.name} » est désactivé.`);
    else if (committeeValidators(deliverable.validatorTeam.members, deliverable.ownerId).length === 0) {
      blockers.push(`Le comité « ${deliverable.validatorTeam.name} » ne compte aucun membre habilité à valider.`);
    }
  } else if (!deliverable.validatorId && deliverable.ownerId && needsValidator(deliverable.owner?.profile)) {
    blockers.push("Aucun validateur n’est désigné pour ce livrable.");
  }
  return blockers;
}

/**
 * Livrable soumis ou validé dont ce document est une version (courante ou antérieure) :
 * son historique fait foi et ne se supprime pas (SF-07).
 */
export async function lockedDeliverableOf(documentId: string) {
  let current: string | null = documentId;
  for (let depth = 0; current && depth < 100; depth++) {
    const deliverable = await db.deliverable.findUnique({ where: { documentId: current }, select: { name: true, status: true } });
    if (deliverable) return deliverableLocked(deliverable.status) ? deliverable.name : null;
    const next: { id: string } | null = await db.document.findUnique({ where: { previousId: current }, select: { id: true } });
    current = next?.id ?? null;
  }
  return null;
}

