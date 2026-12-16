import "server-only";

/**
 * Fournisseurs d'IA. Le module est indépendant du fournisseur : brancher un service (en ligne
 * ou hébergé en interne) consiste à ajouter ici une implémentation, après décision de la
 * direction sur la sortie des données. Aucun fournisseur n'est branché à ce jour.
 */
export type AiPrompt = { system: string; user: string };

export interface AiProvider {
  id: string;
  label: string;
  /** Où vont les données : affiché aux administrateurs */
  dataLocation: string;
  /** Prêt à l'emploi (configuration présente sur le serveur) */
  available(): boolean;
  complete(prompt: AiPrompt): Promise<string>;
}

const NONE: AiProvider = {
  id: "aucun",
  label: "Aucun fournisseur branché",
  dataLocation: "Aucune donnée ne quitte la plateforme.",
  available: () => false,
  complete: async () => {
    throw new Error("Aucun fournisseur d’IA n’est branché.");
  },
};

export const AI_PROVIDERS: AiProvider[] = [NONE];

export function aiProvider(id: string): AiProvider {
  return AI_PROVIDERS.find((p) => p.id === id) ?? NONE;
}
