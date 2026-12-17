export type Tone = "brand" | "green" | "red" | "amber" | "zinc";

export const AUDIT_ACTIONS: Record<string, { label: string; tone: Tone }> = {
  CREATE: { label: "Création", tone: "green" },
  UPDATE: { label: "Modification", tone: "brand" },
  DELETE: { label: "Suppression", tone: "red" },
  LOGIN: { label: "Connexion", tone: "zinc" },
  LOGOUT: { label: "Déconnexion", tone: "zinc" },
  LOGIN_FAILED: { label: "Échec de connexion", tone: "amber" },
  PASSWORD_CHANGE: { label: "Changement de mot de passe", tone: "zinc" },
  PASSWORD_RESET: { label: "Réinitialisation du mot de passe", tone: "amber" },
  ACCESS_DENIED: { label: "Accès refusé", tone: "red" },
  ACCESS_EXPIRED: { label: "Accès échu", tone: "amber" },
  INVITE: { label: "Invitation d’un externe", tone: "brand" },
  VIEW: { label: "Consultation", tone: "zinc" },
  DOWNLOAD: { label: "Téléchargement", tone: "brand" },
  EXPORT: { label: "Export", tone: "brand" },
  PURGE: { label: "Purge (conservation échue)", tone: "amber" },
  CHARTER_PUBLISH: { label: "Publication de la charte", tone: "brand" },
  CHARTER_ACCEPT: { label: "Acceptation de la charte", tone: "green" },
  AI_REQUEST: { label: "Assistant IA", tone: "amber" },
};

export const auditAction = (action: string) => AUDIT_ACTIONS[action] ?? { label: action, tone: "zinc" as Tone };

/** Actions de simple lecture, masquables dans le journal. */
export const READ_ACTIONS = ["VIEW", "DOWNLOAD", "EXPORT"];
