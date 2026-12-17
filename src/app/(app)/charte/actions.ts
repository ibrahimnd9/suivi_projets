"use server";

import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requestMeta, requireUser } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { latestCharter } from "@/lib/charter";

/** Acceptation de la charte par la personne connectée : seule la dernière version compte. */
export async function acceptCharter(charterId: string) {
  const user = await requireUser({ allowExternal: true, allowPendingCharter: true });
  const charter = await latestCharter();
  // Une version remplacée entre l'affichage et le clic : on réaffiche la nouvelle.
  if (!charter || charter.id !== charterId) redirect("/charte");

  const existing = await db.charterAcceptance.findUnique({
    where: { charterId_userId: { charterId, userId: user.id } },
  });
  if (!existing) {
    const { ipAddress } = await requestMeta();
    await db.charterAcceptance.create({ data: { charterId, userId: user.id, ipAddress } });
    await audit({
      actor: user,
      action: "CHARTER_ACCEPT",
      entity: "Charte d’utilisation",
      entityId: charter.id,
      entityLabel: `${charter.title} — version ${charter.version}`,
    });
  }
  redirect(user.profile === "EXTERNE" ? "/mes-actions" : "/");
}
