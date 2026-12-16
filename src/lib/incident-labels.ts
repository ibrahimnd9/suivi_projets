import type { IncidentSeverity, IncidentStatus } from "@/generated/prisma/enums";

export const INCIDENT_SEVERITY_LABELS: Record<IncidentSeverity, string> = {
  MINEURE: "Mineure",
  MAJEURE: "Majeure",
  CRITIQUE: "Critique",
};

export const INCIDENT_SEVERITY_TONES: Record<IncidentSeverity, "zinc" | "amber" | "red"> = {
  MINEURE: "zinc",
  MAJEURE: "amber",
  CRITIQUE: "red",
};

export const INCIDENT_STATUS_LABELS: Record<IncidentStatus, string> = {
  OUVERT: "Ouvert",
  EN_TRAITEMENT: "En traitement",
  RESOLU: "Résolu",
  CLOS: "Clos",
};

export const INCIDENT_STATUS_TONES: Record<IncidentStatus, "zinc" | "brand" | "amber" | "green" | "red"> = {
  OUVERT: "red",
  EN_TRAITEMENT: "amber",
  RESOLU: "green",
  CLOS: "zinc",
};

export const isIncidentOpen = (status: IncidentStatus) => status === "OUVERT" || status === "EN_TRAITEMENT";
