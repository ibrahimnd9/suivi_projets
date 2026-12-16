import type { OrganizationKind } from "@/generated/prisma/enums";

export const ORGANIZATION_KIND_LABELS: Record<OrganizationKind, string> = {
  PARTENAIRE: "Partenaire",
  BAILLEUR: "Bailleur",
  PRESTATAIRE: "Prestataire",
  ADMINISTRATION: "Administration",
  AUTRE: "Autre",
};
