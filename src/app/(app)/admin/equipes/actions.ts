"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { displayName, requirePermission } from "@/lib/auth/session";
import { audit, auditChanges } from "@/lib/audit";
import { TEAM_KIND_LABELS, isUsableMember } from "@/lib/teams";
import { TeamKind } from "@/generated/prisma/enums";
import type { FormState } from "@/components/ui";

const optionalText = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : null));

const teamSchema = z.object({
  name: z.string().trim().min(2, "Nom requis."),
  kind: z.enum(TeamKind),
  description: optionalText,
  leaderId: optionalText,
});

const LABELS = { name: "Nom", kind: "Nature", description: "Mission", leader: "Animateur / président", members: "Membres" };

const OPEN_DILIGENCE = { status: { code: { notIn: ["VALIDEE", "CLOTUREE", "ANNULEE"] } } };

/**
 * Crée ou met à jour une équipe ou un comité (SF-04). L'animateur est toujours membre.
 * Un comité ne compte que des comptes internes : un externe n'est jamais validateur (SF-02).
 */
export async function saveTeam(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const actor = await requirePermission("admin.organisation");
  const parsed = teamSchema.safeParse({
    name: formData.get("name") ?? "",
    kind: formData.get("kind") ?? "EQUIPE",
    description: formData.get("description") ?? undefined,
    leaderId: formData.get("leaderId") ?? undefined,
  });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const data = parsed.data;

  const memberIds = new Set(formData.getAll("memberIds").map(String).filter(Boolean));
  if (data.leaderId) memberIds.add(data.leaderId);

  const duplicate = await db.team.findUnique({ where: { name: data.name } });
  if (duplicate && duplicate.id !== id) return { fieldErrors: { name: ["Une équipe ou un comité porte déjà ce nom."] } };

  const before = id
    ? await db.team.findUnique({ where: { id }, include: { leader: true, members: { include: { user: true } } } })
    : null;
  if (id && !before) return { error: "Équipe introuvable." };

  const users = await db.user.findMany({
    where: { id: { in: [...memberIds] } },
    include: { organization: { select: { active: true } } },
  });
  if (users.length !== memberIds.size) return { error: "Un des membres choisis est introuvable." };
  const previous = new Set(before?.members.map((m) => m.userId) ?? []);
  // Un compte devenu inutilisable peut rester membre, mais on n'en ajoute pas de nouveau
  const unusable = users.filter((u) => !previous.has(u.id) && !isUsableMember(u));
  if (unusable.length) {
    return { fieldErrors: { memberIds: [`Compte désactivé ou accès échu : ${unusable.map(displayName).join(", ")}.`] } };
  }
  const leader = users.find((u) => u.id === data.leaderId);
  if (leader?.profile === "EXTERNE") {
    return { fieldErrors: { leaderId: ["L’animateur ou le président est un compte interne."] } };
  }
  if (data.kind === "COMITE") {
    const externals = users.filter((u) => u.profile === "EXTERNE");
    if (externals.length) {
      return {
        fieldErrors: {
          memberIds: [`Un comité valide des diligences : il ne compte pas d’externe (${externals.map(displayName).join(", ")}).`],
        },
      };
    }
  }
  if (before?.kind === "COMITE" && data.kind === "EQUIPE") {
    const pending = await db.diligence.count({ where: { validatorTeamId: id!, ...OPEN_DILIGENCE } });
    if (pending) {
      return { fieldErrors: { kind: [`Ce comité valide encore ${pending} diligence(s) en cours : il reste un comité.`] } };
    }
  }

  const view = (t: { name: string; kind: TeamKind; description: string | null }, leaderName: string | null, names: string[]) => ({
    name: t.name,
    kind: TEAM_KIND_LABELS[t.kind],
    description: t.description,
    leader: leaderName,
    members: names.sort((a, b) => a.localeCompare(b, "fr")).join(", ") || null,
  });
  const after = view(data, leader ? displayName(leader) : null, users.map(displayName));

  if (before) {
    await db.team.update({ where: { id: id! }, data });
    await db.teamMember.deleteMany({ where: { teamId: id!, userId: { notIn: [...memberIds] } } });
    await db.teamMember.createMany({
      data: [...memberIds].filter((u) => !previous.has(u)).map((userId) => ({ teamId: id!, userId })),
    });
    await auditChanges(
      { actor, entity: "Équipe", entityId: id!, entityLabel: data.name },
      view(before, before.leader ? displayName(before.leader) : null, before.members.map((m) => displayName(m.user))),
      after,
      LABELS,
    );
    revalidatePath("/admin/equipes");
    return { success: `${TEAM_KIND_LABELS[data.kind]} mis(e) à jour.` };
  }

  const created = await db.team.create({
    data: { ...data, members: { create: [...memberIds].map((userId) => ({ userId })) } },
  });
  await audit({
    actor,
    action: "CREATE",
    entity: "Équipe",
    entityId: created.id,
    entityLabel: created.name,
    newValue: `${after.kind} — ${memberIds.size} membre(s)${after.members ? ` : ${after.members}` : ""}`,
  });
  revalidatePath("/admin/equipes");
  return { success: `${TEAM_KIND_LABELS[data.kind]} « ${created.name} » créé(e).` };
}

/**
 * Désactive ou réactive. Un comité désactivé ne peut plus être désigné ; s'il valide encore des
 * diligences en cours, la désactivation est refusée pour ne pas les laisser sans validateur.
 */
export async function toggleTeam(id: string): Promise<FormState> {
  const actor = await requirePermission("admin.organisation");
  const team = await db.team.findUnique({ where: { id } });
  if (!team) return { error: "Équipe introuvable." };
  if (team.active && team.kind === "COMITE") {
    const pending = await db.diligence.count({ where: { validatorTeamId: id, ...OPEN_DILIGENCE } });
    if (pending) {
      return { error: `Ce comité valide encore ${pending} diligence(s) en cours : désignez d’abord un autre validateur.` };
    }
  }
  await db.team.update({ where: { id }, data: { active: !team.active } });
  await audit({
    actor,
    action: "UPDATE",
    entity: "Équipe",
    entityId: id,
    entityLabel: team.name,
    field: "Statut",
    oldValue: team.active ? "Active" : "Désactivée",
    newValue: team.active ? "Désactivée" : "Active",
  });
  revalidatePath("/admin/equipes");
  return { success: team.active ? "Désactivé(e)." : "Réactivé(e)." };
}
