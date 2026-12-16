import "server-only";
import { db } from "@/lib/db";

/** Usages de l'assistant IA. L'IA propose ; une personne relit et décide, rien n'est enregistré seul. */
export const AI_USE_CASES = {
  "synthese-projet": "Synthèse de la situation d’un projet",
} as const;

export type AiUseCase = keyof typeof AI_USE_CASES;

export type AiSettings = {
  /** Interrupteur général, désactivé par défaut */
  enabled: boolean;
  /** Fournisseur retenu ; « aucun » tant que la direction n'a pas tranché */
  provider: string;
  useCases: AiUseCase[];
};

const DEFAULTS: AiSettings = { enabled: false, provider: "aucun", useCases: [] };

export async function getAiSettings(): Promise<AiSettings> {
  const row = await db.appSetting.findUnique({ where: { key: "ai" } });
  const value = { ...DEFAULTS, ...((row?.value as Partial<AiSettings> | null) ?? {}) };
  return { ...value, useCases: value.useCases.filter((u): u is AiUseCase => u in AI_USE_CASES) };
}

export async function saveAiSettings(settings: AiSettings) {
  await db.appSetting.upsert({ where: { key: "ai" }, update: { value: settings }, create: { key: "ai", value: settings } });
}
