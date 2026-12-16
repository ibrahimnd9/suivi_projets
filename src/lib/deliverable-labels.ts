import type { DeliverableStatus } from "@/generated/prisma/enums";

export const DELIVERABLE_STATUS_LABELS: Record<DeliverableStatus, string> = {
  PREVU: "Prévu",
  EN_COURS: "En cours",
  LIVRE: "Soumis à validation",
  A_CORRIGER: "À corriger",
  VALIDE: "Validé",
  ANNULE: "Annulé",
};

export const DELIVERABLE_STATUS_TONES: Record<DeliverableStatus, "zinc" | "brand" | "amber" | "green" | "red"> = {
  PREVU: "zinc",
  EN_COURS: "brand",
  LIVRE: "amber",
  A_CORRIGER: "red",
  VALIDE: "green",
  ANNULE: "zinc",
};
