import "server-only";
import { audit } from "@/lib/audit";
import { getAiSettings, AI_USE_CASES, type AiUseCase } from "@/lib/ai/settings";
import { aiProvider } from "@/lib/ai/providers";
import { buildProjectBrief, type ProjectBrief } from "@/lib/ai/project-brief";

type Actor = { id: string; firstName: string; lastName: string };

export type AiOutcome =
  | { status: "disabled" | "use-case-off" | "not-found" }
  | { status: "confidential"; brief: ProjectBrief }
  | { status: "no-provider" | "preview"; brief: ProjectBrief }
  | { status: "ok"; brief: ProjectBrief; text: string }
  | { status: "error"; brief: ProjectBrief; message: string };

/**
 * Point d'entrée unique de l'assistant (SF-14). Vérifie l'interrupteur, l'usage et la
 * confidentialité, construit les données minimisées, puis appelle le fournisseur s'il y en a
 * un. Chaque passage est tracé : qui, quel projet, quel usage, quel volume, quel fournisseur —
 * jamais le contenu. `preview` montre les données sans rien envoyer.
 */
export async function runProjectAssistant(
  actor: Actor,
  projectId: string,
  useCase: AiUseCase,
  { preview = false }: { preview?: boolean } = {},
): Promise<AiOutcome> {
  const settings = await getAiSettings();
  if (!settings.enabled && !preview) return { status: "disabled" };
  if (!settings.useCases.includes(useCase) && !preview) return { status: "use-case-off" };
  const brief = await buildProjectBrief(projectId);
  if (!brief) return { status: "not-found" };
  if (brief.confidential) return { status: "confidential", brief };

  const provider = aiProvider(settings.provider);
  const size = brief.prompt.system.length + brief.prompt.user.length;
  const base = { actor, action: "AI_REQUEST", entity: "Assistant IA", entityId: projectId, entityLabel: brief.projectCode, field: AI_USE_CASES[useCase] };

  if (preview || !provider.available()) {
    await audit({ ...base, newValue: `Aperçu des données, rien n’est envoyé (${size} caractères)` });
    return { status: preview ? "preview" : "no-provider", brief };
  }
  try {
    const text = await provider.complete(brief.prompt);
    await audit({ ...base, newValue: `Envoyé à ${provider.label} (${size} caractères), réponse de ${text.length} caractères` });
    return { status: "ok", brief, text };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur inconnue";
    await audit({ ...base, newValue: `Échec de l’appel à ${provider.label} : ${message}` });
    return { status: "error", brief, message };
  }
}
