/**
 * Familles d'alertes (SF-03) : chaque personne peut couper le courriel d'une famille,
 * sauf pour les alertes critiques, toujours envoyées.
 */
export const NOTIFICATION_FAMILIES = {
  DILIGENCES: "Diligences et livrables : affectations, validations, reports",
  PLANNING: "Planification : tâches, jalons, échéances de projet",
  RISQUES_BUDGET: "Risques, incidents et budget",
  TEMPS: "Fiches de temps",
  COMPTE: "Compte et invitations",
  ESCALADES: "Escalades et relances",
} as const;

export type NotificationFamily = keyof typeof NOTIFICATION_FAMILIES;

export function familyOf(category: string): NotificationFamily {
  if (category.startsWith("ESCALADE") || category.startsWith("RELANCE")) return "ESCALADES";
  if (category.startsWith("DILIGENCE") || category.startsWith("LIVRABLE")) return "DILIGENCES";
  if (category.startsWith("TACHE") || category.startsWith("JALON") || category.startsWith("PROJET")) return "PLANNING";
  if (category.startsWith("RISQUE") || category.startsWith("INCIDENT") || category.startsWith("BUDGET")) return "RISQUES_BUDGET";
  if (category.startsWith("TEMPS")) return "TEMPS";
  return "COMPTE";
}

/** Une escalade se publie aussi sur Teams, quel que soit son niveau. */
export const isEscalation = (category: string) => familyOf(category) === "ESCALADES";

export const DELIVERY_STATUS_LABELS = {
  EN_ATTENTE: "En attente",
  ENVOYE: "Envoyé",
  ECHEC: "En échec",
  IGNORE: "Ignoré",
} as const;

export const DELIVERY_CHANNEL_LABELS = { EMAIL: "Courriel", TEAMS: "Teams" } as const;
