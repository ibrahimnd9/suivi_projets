import type {
  PtbaActivityStatus,
  PtbaDeliverableStatus,
  PtbaPrerequisiteStatus,
  PtbaRole,
  PtbaYearStatus,
  StrategicStatus,
} from "@/generated/prisma/enums";

/** Libellés partagés entre le serveur et les composants clients. */
export const STRATEGIC_STATUS_LABELS: Record<StrategicStatus, string> = {
  PREVU: "Prévu",
  EN_COURS: "En cours",
  ATTEINT: "Atteint",
  PARTIELLEMENT_ATTEINT: "Partiellement atteint",
  NON_ATTEINT: "Non atteint",
  ABANDONNE: "Abandonné",
};

export const STRATEGIC_STATUS_TONES: Record<StrategicStatus, "zinc" | "brand" | "green" | "amber" | "red"> = {
  PREVU: "zinc",
  EN_COURS: "brand",
  ATTEINT: "green",
  PARTIELLEMENT_ATTEINT: "amber",
  NON_ATTEINT: "red",
  ABANDONNE: "zinc",
};

export const PTBA_YEAR_STATUS_LABELS: Record<PtbaYearStatus, string> = {
  PREPARATION: "En préparation",
  VALIDATION_DGA: "En validation DGA",
  VALIDATION_DG: "En validation DG",
  SOUMIS_CA: "Soumis au Conseil d’administration",
  EN_EXECUTION: "En exécution",
  CLOS: "Clos",
};

export const PTBA_YEAR_STATUS_TONES: Record<PtbaYearStatus, "zinc" | "brand" | "amber" | "green"> = {
  PREPARATION: "zinc",
  VALIDATION_DGA: "amber",
  VALIDATION_DG: "amber",
  SOUMIS_CA: "amber",
  EN_EXECUTION: "green",
  CLOS: "brand",
};

export const PTBA_ACTIVITY_STATUS_LABELS: Record<PtbaActivityStatus, string> = {
  NON_DEMARREE: "Non démarrée",
  EN_PREPARATION: "En préparation",
  EN_COURS: "En cours",
  EN_RETARD: "En retard",
  SUSPENDUE: "Suspendue",
  TERMINEE: "Terminée",
  ANNULEE: "Annulée",
};

export const PTBA_ACTIVITY_STATUS_TONES: Record<PtbaActivityStatus, "zinc" | "brand" | "amber" | "red" | "green"> = {
  NON_DEMARREE: "zinc",
  EN_PREPARATION: "zinc",
  EN_COURS: "brand",
  EN_RETARD: "red",
  SUSPENDUE: "amber",
  TERMINEE: "green",
  ANNULEE: "zinc",
};

/** Activités considérées comme soldées : elles n'alimentent plus les alertes. */
export const PTBA_CLOSED_STATUSES: PtbaActivityStatus[] = ["TERMINEE", "ANNULEE"];

export const QUARTERS = [
  { key: "q1", label: "T1" },
  { key: "q2", label: "T2" },
  { key: "q3", label: "T3" },
  { key: "q4", label: "T4" },
] as const;

// ─── Exécution des activités PTBA (lot P2) ──────────────────────────────────

export const PTBA_ROLE_LABELS: Record<PtbaRole, string> = {
  PRINCIPAL: "Responsable principal",
  SECONDAIRE: "Responsable secondaire",
  SUPERVISEUR: "Superviseur",
  VALIDATEUR: "Validateur",
  PARTICIPANT: "Participant",
};

/** Rôles tenus par une seule personne à la fois ; les participants peuvent être plusieurs. */
export const PTBA_SINGLE_ROLES: PtbaRole[] = ["PRINCIPAL", "SECONDAIRE", "SUPERVISEUR", "VALIDATEUR"];

export const PTBA_DELIVERABLE_STATUS_LABELS: Record<PtbaDeliverableStatus, string> = {
  A_PRODUIRE: "À produire",
  SOUMIS: "Soumis",
  A_CORRIGER: "À corriger",
  VALIDE: "Validé",
};

export const PTBA_DELIVERABLE_STATUS_TONES: Record<PtbaDeliverableStatus, "zinc" | "brand" | "amber" | "green"> = {
  A_PRODUIRE: "zinc",
  SOUMIS: "brand",
  A_CORRIGER: "amber",
  VALIDE: "green",
};

export const PTBA_PREREQUISITE_STATUS_LABELS: Record<PtbaPrerequisiteStatus, string> = {
  A_LEVER: "À lever",
  EN_COURS: "En cours",
  LEVE: "Levé",
  ABANDONNE: "Sans objet",
};

export const PTBA_PREREQUISITE_STATUS_TONES: Record<PtbaPrerequisiteStatus, "zinc" | "brand" | "green"> = {
  A_LEVER: "zinc",
  EN_COURS: "brand",
  LEVE: "green",
  ABANDONNE: "zinc",
};
