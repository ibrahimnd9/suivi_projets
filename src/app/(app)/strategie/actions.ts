"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { audit, auditChanges } from "@/lib/audit";
import type { FormState } from "@/components/ui";

const optionalText = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : null));
const code = z
  .string()
  .trim()
  .min(1, "Code requis.")
  .max(30, "Code trop long.")
  .transform((v) => v.toUpperCase());


// ─── Plan stratégique ───────────────────────────────────────────────────────

const planSchema = z.object({
  code,
  name: z.string().trim().min(2, "Intitulé requis."),
  startYear: z.coerce.number().int().min(2000).max(2100),
  endYear: z.coerce.number().int().min(2000).max(2100),
  vision: optionalText,
  mission: optionalText,
  orientations: optionalText,
});

export async function savePlan(planId: string | null, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requirePermission("strategy.manage");
  const parsed = planSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const data = parsed.data;
  if (data.endYear < data.startYear) {
    return { fieldErrors: { endYear: ["L’année de fin doit suivre l’année de début."] } };
  }

  const duplicate = await db.strategicPlan.findUnique({ where: { code: data.code } });
  if (duplicate && duplicate.id !== planId) return { error: `Le code « ${data.code} » existe déjà.` };

  if (planId) {
    const before = await db.strategicPlan.findUniqueOrThrow({ where: { id: planId } });
    const after = await db.strategicPlan.update({ where: { id: planId }, data });
    await auditChanges(
      { actor: user, entity: "Plan stratégique", entityId: planId, entityLabel: after.name },
      { ...before, startYear: String(before.startYear), endYear: String(before.endYear) },
      { ...after, startYear: String(after.startYear), endYear: String(after.endYear) },
      {
        code: "Code",
        name: "Intitulé",
        startYear: "Année de début",
        endYear: "Année de fin",
        vision: "Vision",
        mission: "Mission",
        orientations: "Orientations",
      },
    );
  } else {
    const created = await db.strategicPlan.create({ data });
    await audit({ actor: user, action: "CREATE", entity: "Plan stratégique", entityId: created.id, entityLabel: created.name });
  }
  revalidatePath("/strategie");
  return { success: planId ? "Plan stratégique mis à jour." : `Plan « ${data.name} » créé.` };
}

// ─── Axes ───────────────────────────────────────────────────────────────────

// Les axes, objectifs et résultats se construisent désormais dans chaque exercice PTBA
// (src/app/(app)/ptba/structure-actions.ts) ; l'ancienne chaîne est conservée en lecture seule.
