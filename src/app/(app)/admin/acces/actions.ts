"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { displayName, requirePermission } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import type { FormState } from "@/components/ui";

/**
 * Désactivation en lot, depuis la revue des accès. Ni son propre compte, ni le dernier
 * administrateur actif. Les sessions ouvertes sont fermées ; chaque compte est tracé.
 */
export async function deactivateUsers(_: FormState, formData: FormData): Promise<FormState> {
  const actor = await requirePermission("admin.users");
  const ids = [...new Set(formData.getAll("userId").map(String))].filter((id) => id && id !== actor.id);
  if (ids.length === 0) return { error: "Cochez au moins un compte (votre propre compte est exclu)." };

  const users = await db.user.findMany({ where: { id: { in: ids }, active: true } });
  const activeAdmins = await db.user.count({ where: { active: true, profile: "ADMIN" } });
  const adminsTargeted = users.filter((u) => u.profile === "ADMIN").length;
  if (adminsTargeted > 0 && activeAdmins - adminsTargeted < 1) {
    return { error: "Au moins un administrateur doit rester actif." };
  }
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 200) || "Revue des accès";

  for (const user of users) {
    await db.user.update({ where: { id: user.id }, data: { active: false } });
    await db.session.deleteMany({ where: { userId: user.id } });
    await audit({
      actor,
      action: "UPDATE",
      entity: "Utilisateur",
      entityId: user.id,
      entityLabel: `${displayName(user)} (${user.email})`,
      field: "Statut du compte",
      oldValue: "Actif",
      newValue: `Désactivé — ${reason}`,
    });
  }
  revalidatePath("/admin/acces");
  revalidatePath("/admin/utilisateurs");
  return { success: `${users.length} compte${users.length > 1 ? "s" : ""} désactivé${users.length > 1 ? "s" : ""}.` };
}
