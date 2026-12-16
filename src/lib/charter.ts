import "server-only";
import { cache } from "react";
import { db } from "@/lib/db";

/** Dernière version publiée de la charte d'utilisation, ou null si aucune n'est publiée. */
export const latestCharter = cache(() => db.charter.findFirst({ orderBy: { version: "desc" } }));

/**
 * Charte que la personne doit encore accepter : la dernière version publiée, tant qu'elle ne
 * l'a pas acceptée. Sans charte publiée, rien n'est exigé.
 */
export const pendingCharter = cache(async (userId: string) => {
  const charter = await latestCharter();
  if (!charter) return null;
  const accepted = await db.charterAcceptance.findUnique({
    where: { charterId_userId: { charterId: charter.id, userId } },
    select: { id: true },
  });
  return accepted ? null : charter;
});
