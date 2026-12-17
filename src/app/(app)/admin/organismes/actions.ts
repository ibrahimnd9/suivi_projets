"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { audit, auditChanges } from "@/lib/audit";
import { ORGANIZATION_KIND_LABELS } from "@/lib/organizations";
import { OrganizationKind } from "@/generated/prisma/enums";
import type { FormState } from "@/components/ui";

const optionalText = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : null));

const organizationSchema = z.object({
  name: z.string().trim().min(2, "Nom de l’organisme requis."),
  acronym: optionalText,
  kind: z.enum(OrganizationKind),
  contactName: optionalText,
  contactEmail: z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? v.trim().toLowerCase() : null))
    .refine((v) => v === null || z.email().safeParse(v).success, "Adresse email invalide."),
  contactPhone: optionalText,
  notes: optionalText,
});

const LABELS = {
  name: "Nom",
  acronym: "Sigle",
  kind: "Type",
  contactName: "Correspondant",
  contactEmail: "Email du correspondant",
  contactPhone: "Téléphone",
  notes: "Observations",
};

const view = (o: z.infer<typeof organizationSchema>) => ({ ...o, kind: ORGANIZATION_KIND_LABELS[o.kind] });

/** Crée ou met à jour un organisme partenaire (SF-02). */
export async function saveOrganization(id: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const actor = await requirePermission("admin.organisation");
  const parsed = organizationSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const data = parsed.data;

  const duplicate = await db.organization.findUnique({ where: { name: data.name } });
  if (duplicate && duplicate.id !== id) return { fieldErrors: { name: ["Un organisme porte déjà ce nom."] } };

  if (id) {
    const before = await db.organization.findUnique({ where: { id } });
    if (!before) return { error: "Organisme introuvable." };
    const after = await db.organization.update({ where: { id }, data });
    await auditChanges({ actor, entity: "Organisme", entityId: id, entityLabel: after.name }, view(before), view(after), LABELS);
    revalidatePath("/admin/organismes");
    return { success: "Organisme mis à jour." };
  }

  const created = await db.organization.create({ data });
  await audit({ actor, action: "CREATE", entity: "Organisme", entityId: created.id, entityLabel: created.name });
  revalidatePath("/admin/organismes");
  return { success: `Organisme « ${created.name} » créé.` };
}

/**
 * Désactive ou réactive un organisme. Désactiver coupe immédiatement l'accès de tous ses
 * utilisateurs externes (sessions fermées) sans supprimer leurs comptes ni leur historique.
 */
export async function toggleOrganization(id: string) {
  const actor = await requirePermission("admin.organisation");
  const organization = await db.organization.findUnique({ where: { id } });
  if (!organization) return;
  const active = !organization.active;
  await db.organization.update({ where: { id }, data: { active } });
  let closed = 0;
  if (!active) {
    const result = await db.session.deleteMany({ where: { user: { organizationId: id, profile: "EXTERNE" } } });
    closed = result.count;
  }
  await audit({
    actor,
    action: "UPDATE",
    entity: "Organisme",
    entityId: id,
    entityLabel: organization.name,
    field: "Statut",
    oldValue: active ? "Désactivé" : "Actif",
    newValue: active ? "Actif" : `Désactivé — accès de ses utilisateurs externes suspendu (${closed} session(s) fermée(s))`,
  });
  revalidatePath("/admin/organismes");
}
