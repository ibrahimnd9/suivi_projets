"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission, displayName } from "@/lib/auth/session";
import { generateTemporaryPassword, hashPassword } from "@/lib/auth/password";
import { audit, auditChanges } from "@/lib/audit";
import { PROFILE_LABELS } from "@/lib/auth/permissions";
import { Profile } from "@/generated/prisma/enums";
import type { FormState } from "@/components/ui";

const optionalId = z
  .string()
  .optional()
  .transform((v) => (v ? v : null));
const optionalText = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : null));

const userSchema = z.object({
  firstName: z.string().trim().min(1, "Prénom requis."),
  lastName: z.string().trim().min(1, "Nom requis."),
  email: z.email("Adresse email invalide.").transform((v) => v.trim().toLowerCase()),
  profile: z.enum(Profile),
  jobTitle: optionalText,
  phone: optionalText,
  directionId: optionalId,
  poleId: optionalId,
  managerId: optionalId,
  weeklyCapacityHours: z.coerce.number().min(0, "Valeur invalide.").max(80, "Maximum 80 h."),
  organizationId: optionalId,
  accessExpiresAt: z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? new Date(`${v.trim()}T00:00:00Z`) : null))
    .refine((v) => v === null || !Number.isNaN(v.getTime()), "Date invalide."),
});

type UserInput = z.infer<typeof userSchema>;

/**
 * Règles des comptes externes (SF-02) : organisme actif et date de fin d'accès obligatoires ;
 * ni direction, ni pôle, ni N+1, ni capacité de travail. Un compte interne n'a pas d'organisme.
 */
async function applyExternalRules(data: UserInput): Promise<FormState | null> {
  if (data.profile !== "EXTERNE") {
    data.organizationId = null;
    return null;
  }
  const fieldErrors: Record<string, string[]> = {};
  if (!data.organizationId) fieldErrors.organizationId = ["Organisme requis pour un utilisateur externe."];
  else {
    const organization = await db.organization.findUnique({ where: { id: data.organizationId } });
    if (!organization?.active) fieldErrors.organizationId = ["Organisme introuvable ou désactivé."];
  }
  if (!data.accessExpiresAt) fieldErrors.accessExpiresAt = ["Date de fin d’accès requise pour un utilisateur externe."];
  else if (data.accessExpiresAt.toISOString().slice(0, 10) < new Date().toISOString().slice(0, 10)) {
    fieldErrors.accessExpiresAt = ["La date de fin d’accès est déjà passée."];
  }
  if (Object.keys(fieldErrors).length) return { fieldErrors };
  data.directionId = null;
  data.poleId = null;
  data.managerId = null;
  data.weeklyCapacityHours = 0;
  return null;
}

/** Un compte qui devient externe ne doit plus tenir de rôle interne. */
async function internalRolesHeld(userId: string): Promise<string[]> {
  const [led, sponsored, reports, validations, roles, committees] = await Promise.all([
    db.project.count({ where: { OR: [{ leadId: userId }, { ownerId: userId }] } }),
    db.project.count({ where: { sponsorId: userId } }),
    db.user.count({ where: { managerId: userId, active: true } }),
    db.diligence.count({ where: { validatorId: userId } }),
    db.projectMember.count({ where: { userId, role: { in: ["CHEF_DE_PROJET", "RESPONSABLE"] } } }),
    db.team.count({ where: { OR: [{ leaderId: userId }, { kind: "COMITE", members: { some: { userId } } }] } }),
  ]);
  const held: string[] = [];
  if (led) held.push(`responsable ou chef de ${led} projet(s)`);
  if (sponsored) held.push(`commanditaire de ${sponsored} projet(s)`);
  if (reports) held.push(`N+1 de ${reports} collaborateur(s)`);
  if (validations) held.push(`validateur de ${validations} diligence(s)`);
  if (roles) held.push(`chef de projet ou responsable dans ${roles} équipe(s)`);
  if (committees) held.push(`membre d’un comité ou animateur d’une équipe (${committees})`);
  return held;
}

async function validateRelations(data: UserInput, userId?: string): Promise<FormState | null> {
  if (data.poleId) {
    const pole = await db.pole.findUnique({ where: { id: data.poleId } });
    if (!pole || (data.directionId && pole.directionId !== data.directionId)) {
      return { fieldErrors: { poleId: ["Ce pôle n’appartient pas à la direction choisie."] } };
    }
  }
  if (data.managerId && userId) {
    // Empêche les boucles hiérarchiques (A → B → … → A)
    let current: string | null = data.managerId;
    for (let depth = 0; current && depth < 50; depth++) {
      if (current === userId) {
        return { fieldErrors: { managerId: ["Ce choix créerait une boucle hiérarchique."] } };
      }
      const next: { managerId: string | null } | null = await db.user.findUnique({
        where: { id: current },
        select: { managerId: true },
      });
      current = next?.managerId ?? null;
    }
  }
  return null;
}

export async function createUser(_: FormState, formData: FormData): Promise<FormState> {
  const actor = await requirePermission("admin.users");
  const parsed = userSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const data = parsed.data;

  if (await db.user.findUnique({ where: { email: data.email } })) {
    return { fieldErrors: { email: ["Un utilisateur existe déjà avec cet email."] } };
  }
  const externalError = await applyExternalRules(data);
  if (externalError) return externalError;
  const relationError = await validateRelations(data);
  if (relationError) return relationError;

  const temporaryPassword = generateTemporaryPassword();
  const user = await db.user.create({
    data: { ...data, passwordHash: await hashPassword(temporaryPassword), mustChangePassword: true },
  });
  await audit({
    actor,
    action: "CREATE",
    entity: "Utilisateur",
    entityId: user.id,
    entityLabel: `${displayName(user)} (${user.email})`,
    newValue:
      user.profile === "EXTERNE"
        ? `${PROFILE_LABELS[user.profile]} — accès jusqu’au ${user.accessExpiresAt!.toISOString().slice(0, 10)}`
        : PROFILE_LABELS[user.profile],
  });
  revalidatePath("/admin/utilisateurs");
  return {
    success: `Compte créé pour ${displayName(user)}. Mot de passe temporaire à transmettre (à changer obligatoirement à la première connexion) :`,
    secret: temporaryPassword,
  };
}

export async function updateUser(userId: string, _: FormState, formData: FormData): Promise<FormState> {
  const actor = await requirePermission("admin.users");
  const parsed = userSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const data = parsed.data;

  const before = await db.user.findUnique({
    where: { id: userId },
    include: { direction: true, pole: true, manager: true, organization: true },
  });
  if (!before) return { error: "Utilisateur introuvable." };
  const externalError = await applyExternalRules(data);
  if (externalError) return externalError;
  if (data.profile === "EXTERNE" && before.profile !== "EXTERNE") {
    const held = await internalRolesHeld(userId);
    if (held.length) {
      return { fieldErrors: { profile: [`Ce compte ne peut pas devenir externe : il est encore ${held.join(", ")}.`] } };
    }
  }
  if (userId === actor.id && data.profile !== "ADMIN") {
    return { fieldErrors: { profile: ["Vous ne pouvez pas retirer votre propre profil administrateur."] } };
  }
  const duplicate = await db.user.findUnique({ where: { email: data.email } });
  if (duplicate && duplicate.id !== userId) {
    return { fieldErrors: { email: ["Un autre utilisateur utilise déjà cet email."] } };
  }
  const relationError = await validateRelations(data, userId);
  if (relationError) return relationError;

  const after = await db.user.update({
    where: { id: userId },
    data,
    include: { direction: true, pole: true, manager: true, organization: true },
  });
  // Changement de profil : les droits changent, les sessions ouvertes sont fermées.
  if (before.profile !== after.profile) await db.session.deleteMany({ where: { userId } });
  // Devenu externe : les alertes non lues des espaces internes (fiches de temps) n'ont plus d'objet.
  if (after.profile === "EXTERNE" && before.profile !== "EXTERNE") {
    await db.notification.deleteMany({ where: { userId, readAt: null, category: { startsWith: "TEMPS" } } });
  }

  const view = (u: NonNullable<typeof before>) => ({
    firstName: u.firstName,
    lastName: u.lastName,
    email: u.email,
    profile: PROFILE_LABELS[u.profile],
    jobTitle: u.jobTitle,
    phone: u.phone,
    direction: u.direction?.name,
    pole: u.pole?.name,
    manager: u.manager ? displayName(u.manager) : null,
    weeklyCapacityHours: u.weeklyCapacityHours.toString(),
    organization: u.organization?.name,
    accessExpiresAt: u.accessExpiresAt ? u.accessExpiresAt.toISOString().slice(0, 10) : null,
  });
  const count = await auditChanges(
    { actor, entity: "Utilisateur", entityId: userId, entityLabel: `${displayName(after)} (${after.email})` },
    view(before),
    view(after),
    {
      firstName: "Prénom",
      lastName: "Nom",
      email: "Email",
      profile: "Profil",
      jobTitle: "Fonction",
      phone: "Téléphone",
      direction: "Direction",
      pole: "Pôle",
      manager: "Supérieur hiérarchique (N+1)",
      weeklyCapacityHours: "Capacité hebdomadaire (h)",
      organization: "Organisme",
      accessExpiresAt: "Fin d’accès",
    },
  );
  revalidatePath("/admin/utilisateurs");
  return { success: count ? "Modifications enregistrées." : "Aucune modification." };
}

export async function setUserActive(userId: string, active: boolean) {
  const actor = await requirePermission("admin.users");
  if (userId === actor.id) return;
  const user = await db.user.update({ where: { id: userId }, data: { active } });
  if (!active) await db.session.deleteMany({ where: { userId } });
  await audit({
    actor,
    action: "UPDATE",
    entity: "Utilisateur",
    entityId: userId,
    entityLabel: `${displayName(user)} (${user.email})`,
    field: "Statut du compte",
    oldValue: active ? "Désactivé" : "Actif",
    newValue: active ? "Actif" : "Désactivé",
  });
  revalidatePath("/admin/utilisateurs");
  redirect(`/admin/utilisateurs/${userId}`);
}

export async function resetPassword(userId: string): Promise<FormState> {
  const actor = await requirePermission("admin.users");
  const temporaryPassword = generateTemporaryPassword();
  const user = await db.user.update({
    where: { id: userId },
    data: {
      passwordHash: await hashPassword(temporaryPassword),
      mustChangePassword: true,
      failedLoginCount: 0,
      lockedUntil: null,
    },
  });
  await db.session.deleteMany({ where: { userId } });
  await audit({
    actor,
    action: "PASSWORD_RESET",
    entity: "Utilisateur",
    entityId: userId,
    entityLabel: `${displayName(user)} (${user.email})`,
  });
  return { success: "Nouveau mot de passe temporaire (à communiquer à l’utilisateur) :", secret: temporaryPassword };
}
