"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireUser, recordAccessDenied } from "@/lib/auth/session";
import { can, canEditProject, canViewProject } from "@/lib/auth/permissions";
import { audit } from "@/lib/audit";
import { projectShareInYear, refreshActivityProgress } from "@/lib/ptba";
import type { FormState } from "@/components/ui";

const linkSchema = z.object({
  activityId: z.string().min(1, "Choisissez une activité."),
  projectId: z.string().min(1, "Choisissez un projet."),
  contribution: z
    .string()
    .transform((v) => Number(v.replace(",", ".").replace(/\s/g, "")))
    .refine((v) => Number.isFinite(v) && v > 0 && v <= 100, "La part doit être comprise entre 0 et 100 %."),
  comment: z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? v.trim() : null)),
});

const pct = (value: number) => `${Math.round(value * 100) / 100} %`;

/**
 * Le rattachement engage le PTBA et le projet : il est ouvert à qui gère le PTBA et à qui peut
 * modifier le projet (responsable, chef de projet, manager de la direction), jamais aux externes.
 */
async function loadContext(activityId: string, projectId: string) {
  const user = await requireUser();
  const [activity, project] = await Promise.all([
    db.ptbaActivity.findUnique({ where: { id: activityId }, include: { year: true } }),
    db.project.findUnique({ where: { id: projectId }, include: { members: true } }),
  ]);
  if (!activity || !project || !canViewProject(user, project)) return { error: "Activité ou projet introuvable." } as const;
  if (!can(user.profile, "ptba.manage") && !canEditProject(user, project)) {
    await recordAccessDenied(user, "Rattachement PTBA réservé au PTBA et aux responsables du projet");
    return { error: "Vous ne pouvez pas modifier le rattachement de ce projet au PTBA." } as const;
  }
  if (activity.year.status === "CLOS") return { error: `L’exercice ${activity.year.year} est clos : le rattachement est figé.` } as const;
  return { user, activity, project } as const;
}

function revalidate(activityId: string, projectId: string) {
  revalidatePath("/ptba");
  revalidatePath(`/ptba/${activityId}`);
  revalidatePath(`/projets/${projectId}/budget`);
}

/** Crée ou ajuste le rattachement d'un projet à une activité PTBA (SF-09). */
export async function saveProjectLink(_: FormState, formData: FormData): Promise<FormState> {
  const parsed = linkSchema.safeParse(Object.fromEntries(formData));
  // Formulaire compact (une ligne) : l'erreur est affichée en message global.
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Saisie invalide." };
  const { activityId, projectId, contribution, comment } = parsed.data;

  const context = await loadContext(activityId, projectId);
  if ("error" in context) return { error: context.error };
  const { user, activity, project } = context;

  const existing = await db.ptbaProjectLink.findUnique({ where: { activityId_projectId: { activityId, projectId } } });
  // Un projet ne peut pas être imputé à plus de 100 % sur un même exercice : sinon ses dépenses
  // seraient comptées deux fois dans le budget consolidé du PTBA.
  const used = await projectShareInYear(projectId, activity.yearId, existing?.id);
  if (used + contribution > 100 + 1e-9) {
    return {
      error: `${project.code} est déjà imputé à ${pct(used)} sur l’exercice ${activity.year.year} : il reste ${pct(Math.max(0, 100 - used))}.`,
    };
  }

  const base = { actor: user, action: "UPDATE" as const };
  if (existing) {
    if (Number(existing.contribution) === contribution && existing.comment === comment) return { success: "Aucun changement." };
    await db.ptbaProjectLink.update({ where: { id: existing.id }, data: { contribution, comment } });
    for (const target of [
      { entity: "Activité PTBA", entityId: activity.id, entityLabel: `${activity.code} — ${activity.name}`, field: `Part du projet ${project.code}` },
      { entity: "Projet", entityId: project.id, entityLabel: `${project.code} — ${project.name}`, field: `Part imputée à ${activity.code} (${activity.year.year})` },
    ]) {
      await audit({ ...base, ...target, oldValue: pct(Number(existing.contribution)), newValue: pct(contribution) });
    }
  } else {
    await db.ptbaProjectLink.create({ data: { activityId, projectId, contribution, comment } });
    await audit({
      ...base,
      entity: "Activité PTBA",
      entityId: activity.id,
      entityLabel: `${activity.code} — ${activity.name}`,
      field: "Projet lié",
      newValue: `${project.code} (${pct(contribution)})`,
    });
    await audit({
      ...base,
      entity: "Projet",
      entityId: project.id,
      entityLabel: `${project.code} — ${project.name}`,
      field: "Activité PTBA",
      newValue: `${activity.code} — ${activity.name} (${activity.year.year}, ${pct(contribution)})`,
    });
  }

  await refreshActivityProgress(activityId);
  revalidate(activityId, projectId);
  return { success: existing ? "Part mise à jour." : `${project.code} rattaché à ${activity.code}.` };
}

/** Retire le rattachement d'un projet à une activité. */
export async function removeProjectLink(linkId: string) {
  const link = await db.ptbaProjectLink.findUnique({ where: { id: linkId } });
  if (!link) return;
  const context = await loadContext(link.activityId, link.projectId);
  if ("error" in context) return;
  const { user, activity, project } = context;

  await db.ptbaProjectLink.delete({ where: { id: linkId } });
  await audit({
    actor: user,
    action: "UPDATE",
    entity: "Activité PTBA",
    entityId: activity.id,
    entityLabel: `${activity.code} — ${activity.name}`,
    field: "Projet lié",
    oldValue: `${project.code} (${pct(Number(link.contribution))})`,
    newValue: "Retiré",
  });
  await audit({
    actor: user,
    action: "UPDATE",
    entity: "Projet",
    entityId: project.id,
    entityLabel: `${project.code} — ${project.name}`,
    field: "Activité PTBA",
    oldValue: `${activity.code} — ${activity.name} (${activity.year.year})`,
    newValue: "Retiré",
  });
  await refreshActivityProgress(activity.id);
  revalidate(activity.id, project.id);
}
