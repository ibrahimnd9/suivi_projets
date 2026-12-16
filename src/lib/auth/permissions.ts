import type { Profile, ProjectRole } from "@/generated/prisma/enums";

export const PROFILE_LABELS: Record<Profile, string> = {
  ADMIN: "Administrateur",
  DIRECTION: "Direction Générale",
  MANAGER: "Responsable / Manager",
  UTILISATEUR: "Utilisateur",
  EXTERNE: "Externe (partenaire)",
};

/** Profils internes, seuls à pouvoir porter un rôle de pilotage (responsable, chef, N+1, validateur). */
export const INTERNAL_PROFILES = ["ADMIN", "DIRECTION", "MANAGER", "UTILISATEUR"] as const satisfies Profile[];

export const isExternal = (user: { profile: Profile }) => user.profile === "EXTERNE";

/** Rôles qu'un utilisateur externe peut tenir dans l'équipe d'un projet. */
export const EXTERNAL_PROJECT_ROLES: ProjectRole[] = ["MEMBRE", "OBSERVATEUR"];

/**
 * L'accès d'un compte prend fin à l'issue du jour indiqué (date de fin incluse).
 * La date est stockée sans heure : elle est comparée au jour courant en UTC.
 */
export function accessExpired(user: { accessExpiresAt: Date | null }, now = new Date()) {
  if (!user.accessExpiresAt) return false;
  return now.toISOString().slice(0, 10) > user.accessExpiresAt.toISOString().slice(0, 10);
}

/**
 * Motif pour lequel un compte ne peut pas ouvrir ou garder une session (SF-02), ou null :
 * date de fin d'accès dépassée, ou organisme d'un externe absent ou désactivé.
 */
export function accessBlockedReason(
  user: { profile: Profile; accessExpiresAt: Date | null; organization?: { active: boolean } | null },
  now = new Date(),
): "EXPIRED" | "ORGANIZATION" | null {
  if (accessExpired(user, now)) return "EXPIRED";
  if (user.profile === "EXTERNE" && !user.organization?.active) return "ORGANIZATION";
  return null;
}

export const PROJECT_ROLE_LABELS: Record<ProjectRole, string> = {
  CHEF_DE_PROJET: "Chef de projet",
  RESPONSABLE: "Responsable",
  MEMBRE: "Membre de l’équipe",
  OBSERVATEUR: "Observateur",
};

export type Permission =
  | "admin.users"
  | "admin.organisation"
  | "admin.referentiels"
  | "admin.audit"
  | "admin.customFields"
  | "projects.create"
  | "projects.viewAll"
  | "strategy.manage"
  | "ptba.manage"
  | "ptba.validate";

export const PERMISSION_LABELS: Record<Permission, string> = {
  "admin.users": "Gérer les utilisateurs, la charte et la revue des accès",
  "admin.organisation": "Gérer directions, pôles, organismes, équipes et comités",
  "admin.referentiels": "Gérer référentiels, paramètres et notifications",
  "admin.audit": "Consulter le journal de traçabilité et la matrice des droits",
  "admin.customFields": "Gérer les rubriques personnalisées",
  "projects.create": "Créer un projet",
  "projects.viewAll": "Voir tout le portefeuille de projets",
  "strategy.manage": "Gérer le plan stratégique",
  "ptba.manage": "Gérer le PTBA",
  "ptba.validate": "Valider le PTBA",
};

const MATRIX: Record<Profile, Permission[]> = {
  ADMIN: [
    "admin.users",
    "admin.organisation",
    "admin.referentiels",
    "admin.audit",
    "admin.customFields",
    "projects.create",
    "projects.viewAll",
    "strategy.manage",
    "ptba.manage",
    "ptba.validate",
  ],
  DIRECTION: ["admin.audit", "projects.viewAll", "projects.create", "strategy.manage", "ptba.manage", "ptba.validate"],
  MANAGER: ["projects.create", "ptba.manage"],
  UTILISATEUR: [],
  // Aucun droit transversal : l'accès d'un externe découle uniquement de ses affectations.
  EXTERNE: [],
};

/** Matrice des droits transversaux, en lecture seule (SF-14). */
export const PERMISSION_MATRIX: Readonly<Record<Profile, readonly Permission[]>> = MATRIX;

export function can(profile: Profile, permission: Permission) {
  return MATRIX[profile].includes(permission);
}

type ProjectAccessInput = {
  ownerId: string | null;
  leadId: string | null;
  directionId: string | null;
  members?: { userId: string; role: ProjectRole }[];
};

type UserAccessInput = { id: string; profile: Profile; directionId: string | null };

/** Lecture : tout le portefeuille, les projets de sa direction (manager), ou ceux où l'on intervient. */
export function canViewProject(user: UserAccessInput, project: ProjectAccessInput) {
  // Un externe ne voit que les projets où il est explicitement invité (membre de l'équipe).
  if (user.profile === "EXTERNE") return !!project.members?.some((m) => m.userId === user.id);
  if (can(user.profile, "projects.viewAll")) return true;
  if (project.ownerId === user.id || project.leadId === user.id) return true;
  if (project.members?.some((m) => m.userId === user.id)) return true;
  return user.profile === "MANAGER" && !!project.directionId && project.directionId === user.directionId;
}

/** Modification : administrateur, responsable ou chef du projet, manager de la direction porteuse. */
export function canEditProject(user: UserAccessInput, project: ProjectAccessInput) {
  if (user.profile === "EXTERNE") return false;
  if (user.profile === "ADMIN") return true;
  if (project.ownerId === user.id || project.leadId === user.id) return true;
  return user.profile === "MANAGER" && !!project.directionId && project.directionId === user.directionId;
}
