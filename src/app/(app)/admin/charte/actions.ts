"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import type { FormState } from "@/components/ui";

const schema = z.object({
  title: z.string().trim().min(3, "Titre obligatoire.").max(150),
  content: z.string().trim().min(50, "Le texte de la charte doit compter au moins 50 caractères.").max(50_000),
});

/**
 * Publie une nouvelle version de la charte. Les versions publiées ne se modifient pas :
 * chaque utilisateur devra accepter la nouvelle version à sa prochaine page.
 */
export async function publishCharter(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requirePermission("admin.users");
  const parsed = schema.safeParse({ title: formData.get("title"), content: formData.get("content") });
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };

  const last = await db.charter.findFirst({ orderBy: { version: "desc" }, select: { version: true } });
  const version = (last?.version ?? 0) + 1;
  const charter = await db.charter.create({ data: { ...parsed.data, version, publishedById: user.id } });
  await audit({
    actor: user,
    action: "CHARTER_PUBLISH",
    entity: "Charte d’utilisation",
    entityId: charter.id,
    entityLabel: `${charter.title} — version ${version}`,
    newValue: `${parsed.data.content.length} caractères`,
  });
  revalidatePath("/admin/charte");
  return { success: `Version ${version} publiée : chacun devra l’accepter à sa prochaine connexion.` };
}
