import "server-only";
import type { Prisma } from "@/generated/prisma/client";

/**
 * Cloisonnement des utilisateurs externes (SF-02).
 *
 * Un externe n'accède qu'aux projets où il est invité (membre de l'équipe) et, dans ces projets,
 * qu'aux diligences où il intervient et aux pièces qui s'y rattachent ou qu'il a déposées.
 * Ces filtres sont la seule définition de ce périmètre : pages, actions et téléchargements
 * s'y réfèrent.
 */

/** Diligences où l'utilisateur intervient : responsable, contributeur ou validateur. */
export function involvedDiligenceWhere(userId: string): Prisma.DiligenceWhereInput {
  return {
    OR: [{ ownerId: userId }, { validatorId: userId }, { contributions: { some: { userId } } }],
    project: { members: { some: { userId } } },
  };
}

/** Pièces visibles par un externe : celles de ses diligences et celles qu'il a déposées. */
export function externalDocumentWhere(userId: string): Prisma.DocumentWhereInput {
  return {
    project: { members: { some: { userId } } },
    OR: [{ uploadedById: userId }, { diligence: involvedDiligenceWhere(userId) }],
  };
}

/** L'utilisateur intervient-il sur cette diligence ? */
export function isInvolved(
  userId: string,
  diligence: { ownerId: string | null; validatorId: string | null; contributions: { userId: string }[] },
) {
  return (
    diligence.ownerId === userId ||
    diligence.validatorId === userId ||
    diligence.contributions.some((c) => c.userId === userId)
  );
}

/** Onglets d'un projet ouverts à un externe. */
export const EXTERNAL_PROJECT_TABS = ["diligences", "documents"] as const;
