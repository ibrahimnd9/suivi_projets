import "server-only";
import { db } from "@/lib/db";
import { can } from "@/lib/auth/permissions";
import type { Prisma } from "@/generated/prisma/client";
import type { Profile, PtbaRole } from "@/generated/prisma/enums";

/**
 * Exécution d'une activité PTBA (lot P2) : rôles, livrables, préalables.
 * Le rôle sur l'activité est distinct du profil permanent (§ 6.9, § 9.1) : un responsable
 * principal sans droit « Gérer le PTBA » met à jour ses livrables et préalables.
 */

export type Tx = Prisma.TransactionClient;
type Actor = { id: string; profile: Profile };
type RoleRow = { userId: string; role: PtbaRole; endDate: Date | null };

export const today = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
};

export const currentRoles = <T extends RoleRow>(roles: T[]) => roles.filter((r) => r.endDate === null);

export const holdsRole = (roles: RoleRow[], userId: string, ...wanted: PtbaRole[]) =>
  currentRoles(roles).some((r) => r.userId === userId && wanted.includes(r.role));

/** Gérer l'exécution : droit « Gérer le PTBA », ou responsable principal ou secondaire de l'activité. */
export const canManageExecution = (user: Actor, roles: RoleRow[]) =>
  can(user.profile, "ptba.manage") || holdsRole(roles, user.id, "PRINCIPAL", "SECONDAIRE");

/** Déposer la preuve d'un livrable et le soumettre : gestionnaires de l'exécution et producteur désigné. */
export const canSubmitDeliverable = (user: Actor, roles: RoleRow[], deliverable: { producerId: string | null }) =>
  canManageExecution(user, roles) || deliverable.producerId === user.id;

/**
 * Valider un livrable soumis : le validateur du livrable, à défaut celui de l'activité, à défaut
 * une personne ayant le droit « Valider le PTBA ». Jamais celui qui l'a soumis ni son producteur.
 */
export function canReviewDeliverable(
  user: Actor,
  roles: RoleRow[],
  deliverable: { status: string; validatorId: string | null; submittedById: string | null; producerId: string | null },
) {
  if (deliverable.status !== "SOUMIS") return false;
  if (user.id === deliverable.submittedById || user.id === deliverable.producerId) return false;
  const designated = designatedValidator(roles, deliverable);
  return designated ? designated === user.id : can(user.profile, "ptba.validate");
}

/** Validateur désigné d'un livrable, s'il n'est ni son producteur ni la personne qui l'a soumis ; sinon null. */
export function designatedValidator(
  roles: RoleRow[],
  deliverable: { validatorId: string | null; submittedById: string | null; producerId: string | null },
) {
  const designated = deliverable.validatorId ?? currentRoles(roles).find((r) => r.role === "VALIDATEUR")?.userId ?? null;
  return designated && designated !== deliverable.submittedById && designated !== deliverable.producerId ? designated : null;
}

/** Mettre à jour le statut d'un préalable : gestionnaires de l'exécution et responsable du préalable. */
export const canUpdatePrerequisite = (user: Actor, roles: RoleRow[], prerequisite: { ownerId: string | null }) =>
  canManageExecution(user, roles) || prerequisite.ownerId === user.id;

/**
 * Affecte un rôle à fonction unique (principal, secondaire, superviseur, validateur) : le titulaire
 * en cours est clos à la date d'effet, le nouveau commence à cette date. Le responsable principal
 * est aussi recopié sur l'activité (ownerId), lu par les listes et les tableaux de bord.
 * Retourne l'identifiant de l'ancien titulaire, ou undefined si rien ne change.
 */
export async function assignSingleRole(
  tx: Tx,
  input: { activityId: string; role: PtbaRole; userId: string | null; startDate: Date; reason: string; actorId: string | null },
) {
  const current = await tx.ptbaActivityRole.findFirst({ where: { activityId: input.activityId, role: input.role, endDate: null } });
  if ((current?.userId ?? null) === input.userId) return undefined;
  if (current) {
    // Un rôle ouvert et clos le même jour reste visible dans l'historique (fin = début).
    const end = input.startDate < current.startDate ? current.startDate : input.startDate;
    await tx.ptbaActivityRole.update({ where: { id: current.id }, data: { endDate: end, endReason: input.reason } });
  }
  if (input.userId) {
    await tx.ptbaActivityRole.create({
      data: { activityId: input.activityId, role: input.role, userId: input.userId, startDate: input.startDate, assignedById: input.actorId },
    });
  }
  if (input.role === "PRINCIPAL") await tx.ptbaActivity.update({ where: { id: input.activityId }, data: { ownerId: input.userId } });
  return current?.userId ?? null;
}

/**
 * Engagements PTBA en cours tenus par des comptes désactivés (RG-16) : rôles non clos, livrables
 * non validés à produire ou à valider, préalables non levés, sur les exercices non clos.
 * Rien n'est supprimé à la désactivation ; ces engagements attendent une réaffectation.
 */
export async function inactiveHoldings() {
  const openYear = { year: { status: { not: "CLOS" as const } } };
  const [roles, deliverables, prerequisites] = await Promise.all([
    db.ptbaActivityRole.findMany({
      where: { endDate: null, user: { active: false }, activity: openYear },
      select: { userId: true, activityId: true },
    }),
    db.ptbaDeliverable.findMany({
      where: {
        status: { not: "VALIDE" },
        activity: openYear,
        OR: [{ producer: { active: false } }, { validator: { active: false } }],
      },
      select: { producerId: true, validatorId: true, producer: { select: { active: true } }, validator: { select: { active: true } } },
    }),
    db.ptbaPrerequisite.findMany({
      where: { status: { in: ["A_LEVER", "EN_COURS"] }, owner: { active: false }, activity: openYear },
      select: { ownerId: true },
    }),
  ]);
  const counts = new Map<string, { roles: number; activities: Set<string>; deliverables: number; prerequisites: number }>();
  const entry = (userId: string) => {
    if (!counts.has(userId)) counts.set(userId, { roles: 0, activities: new Set(), deliverables: 0, prerequisites: 0 });
    return counts.get(userId)!;
  };
  for (const r of roles) {
    const e = entry(r.userId);
    e.roles += 1;
    e.activities.add(r.activityId);
  }
  for (const d of deliverables) {
    if (d.producerId && d.producer?.active === false) entry(d.producerId).deliverables += 1;
    if (d.validatorId && d.validator?.active === false && d.validatorId !== d.producerId) entry(d.validatorId).deliverables += 1;
  }
  for (const p of prerequisites) entry(p.ownerId!).prerequisites += 1;
  if (counts.size === 0) return [];
  const users = await db.user.findMany({ where: { id: { in: [...counts.keys()] } }, orderBy: [{ lastName: "asc" }] });
  return users.map((user) => {
    const c = counts.get(user.id)!;
    return { user, roles: c.roles, activities: c.activities.size, deliverables: c.deliverables, prerequisites: c.prerequisites };
  });
}
