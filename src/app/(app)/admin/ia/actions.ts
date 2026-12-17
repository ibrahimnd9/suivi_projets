"use server";

import { revalidatePath } from "next/cache";
import { requirePermission } from "@/lib/auth/session";
import { audit } from "@/lib/audit";
import { AI_USE_CASES, getAiSettings, saveAiSettings, type AiUseCase } from "@/lib/ai/settings";
import { AI_PROVIDERS } from "@/lib/ai/providers";
import type { FormState } from "@/components/ui";

export async function saveAiSettingsAction(_: FormState, formData: FormData): Promise<FormState> {
  const user = await requirePermission("admin.referentiels");
  const before = await getAiSettings();
  const provider = String(formData.get("provider") ?? "aucun");
  if (!AI_PROVIDERS.some((p) => p.id === provider)) return { fieldErrors: { provider: ["Fournisseur inconnu."] } };
  const useCases = formData.getAll("useCases").map(String).filter((u): u is AiUseCase => u in AI_USE_CASES);
  const after = { enabled: formData.get("enabled") === "on", provider, useCases };
  await saveAiSettings(after);

  const describe = (s: typeof after) =>
    `${s.enabled ? "Activé" : "Désactivé"} · ${s.provider} · ${s.useCases.map((u) => AI_USE_CASES[u]).join(", ") || "aucun usage"}`;
  if (describe(before) !== describe(after)) {
    await audit({ actor: user, action: "UPDATE", entity: "Paramètres", entityLabel: "Assistant IA", oldValue: describe(before), newValue: describe(after) });
  }
  revalidatePath("/admin/ia");
  return { success: "Réglages de l’assistant IA enregistrés." };
}
