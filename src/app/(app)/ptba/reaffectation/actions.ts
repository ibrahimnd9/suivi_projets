"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requirePermission, displayName } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { notifyUsers } from "@/lib/diligences";
import { assignSingleRole, today } from "@/lib/ptba-execution";
import { PTBA_ROLE_LABELS } from "@/lib/strategy-labels";
import type { FormState } from "@/components/ui";

/**
 * Réaffecte à une autre personne les engagements PTBA en cours d'un compte désactivé (RG-16, REC-10) :
 * rôles (clos à la date d'effet, l'historique reste), livrables non validés qu'il produit ou valide,
 * préalables non levés dont il est responsable. Les exercices clos ne sont pas touchés.
 */
export async function reassignHoldings(fromUserId: string, _: FormState, formData: FormData): Promise<FormState> {
  const actor = await requirePermission("ptba.manage");
  const toUserId = String(formData.get("toUserId") ?? "");
  const rawDate = String(formData.get("startDate") ?? "");
  const startDate = rawDate ? new Date(`${rawDate}T00:00:00Z`) : today();
  if (Number.isNaN(startDate.getTime())) return { fieldErrors: { startDate: ["Date invalide."] } };

  const [from, to] = await Promise.all([
    db.user.findUnique({ where: { id: fromUserId } }),
    toUserId ? db.user.findUnique({ where: { id: toUserId } }) : null,
  ]);
  if (!from) return { error: "Compte introuvable." };
  if (from.active) return { error: "Ce compte est actif : changez ses rôles depuis chaque activité." };
  if (!to || !to.active || to.profile === "EXTERNE") return { fieldErrors: { toUserId: ["Choisissez un compte interne actif."] } };

  const openYear = { year: { status: { not: "CLOS" as const } } };
  const reason = `Réaffectation (compte de ${displayName(from)} désactivé)`;
  const touched = new Map<string, { code: string; name: string; changes: string[] }>();
  const note = (activity: { id: string; code: string; name: string }, change: string) => {
    if (!touched.has(activity.id)) touched.set(activity.id, { code: activity.code, name: activity.name, changes: [] });
    touched.get(activity.id)!.changes.push(change);
  };

  await db.$transaction(async (tx) => {
    const roles = await tx.ptbaActivityRole.findMany({
      where: { userId: from.id, endDate: null, activity: openYear },
      include: { activity: { select: { id: true, code: true, name: true } } },
    });
    for (const role of roles) {
      if (role.role === "PARTICIPANT") {
        const end = startDate < role.startDate ? role.startDate : startDate;
        await tx.ptbaActivityRole.update({ where: { id: role.id }, data: { endDate: end, endReason: reason } });
        const already = await tx.ptbaActivityRole.findFirst({
          where: { activityId: role.activityId, userId: to.id, role: "PARTICIPANT", endDate: null },
        });
        if (!already) {
          await tx.ptbaActivityRole.create({
            data: { activityId: role.activityId, userId: to.id, role: "PARTICIPANT", startDate, assignedById: actor.id },
          });
        }
      } else {
        await assignSingleRole(tx, { activityId: role.activityId, role: role.role, userId: to.id, startDate, reason, actorId: actor.id });
      }
      note(role.activity, PTBA_ROLE_LABELS[role.role]);
    }

    const deliverables = await tx.ptbaDeliverable.findMany({
      where: { status: { not: "VALIDE" }, activity: openYear, OR: [{ producerId: from.id }, { validatorId: from.id }] },
      include: { activity: { select: { id: true, code: true, name: true } } },
    });
    for (const d of deliverables) {
      const producer = d.producerId === from.id;
      // Le nouveau titulaire ne peut pas être à la fois producteur et validateur d'un même livrable.
      const validatorId = d.validatorId === from.id ? (d.producerId === to.id ? null : to.id) : d.validatorId === to.id && producer ? null : d.validatorId;
      await tx.ptbaDeliverable.update({ where: { id: d.id }, data: { producerId: producer ? to.id : d.producerId, validatorId } });
      note(d.activity, `livrable « ${d.title} »`);
    }

    const prerequisites = await tx.ptbaPrerequisite.findMany({
      where: { ownerId: from.id, status: { in: ["A_LEVER", "EN_COURS"] }, activity: openYear },
      include: { activity: { select: { id: true, code: true, name: true } } },
    });
    for (const p of prerequisites) {
      await tx.ptbaPrerequisite.update({ where: { id: p.id }, data: { ownerId: to.id } });
      note(p.activity, "préalable");
    }
  });

  for (const [activityId, entry] of touched) {
    await audit({
      actor,
      action: "UPDATE",
      entity: "Activité PTBA",
      entityId: activityId,
      entityLabel: `${entry.code} — ${entry.name}`,
      field: `Réaffectation (effet au ${startDate.toISOString().slice(0, 10)}) : ${entry.changes.join(", ")}`,
      oldValue: displayName(from),
      newValue: displayName(to),
    });
  }
  if (touched.size > 0) {
    await notifyUsers([to.id], {
      level: "INFO",
      category: "DILIGENCE_PTBA_REAFFECTATION",
      title: `${touched.size} activité(s) PTBA vous sont réaffectées`,
      body: `Engagements repris de ${displayName(from)} : ${[...touched.values()].map((e) => e.code).join(", ")}.`,
      link: "/ptba",
      dedupeKey: `ptba-reaffectation:${from.id}:${to.id}:${Date.now()}`,
    });
  }
  revalidatePath("/ptba", "layout");
  return {
    success: touched.size
      ? `${touched.size} activité(s) réaffectée(s) à ${displayName(to)} ; l’historique des rôles est conservé.`
      : "Aucun engagement en cours à réaffecter.",
  };
}
