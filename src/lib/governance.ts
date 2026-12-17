import "server-only";
import { db } from "@/lib/db";
import { PERMISSION_LABELS, PERMISSION_MATRIX, PROFILE_LABELS, type Permission } from "@/lib/auth/permissions";
import type { Profile } from "@/generated/prisma/enums";

export const PROFILES: Profile[] = ["ADMIN", "DIRECTION", "MANAGER", "UTILISATEUR", "EXTERNE"];

/** Droits transversaux : une ligne par droit, une colonne par profil. */
export function permissionRows() {
  return (Object.keys(PERMISSION_LABELS) as Permission[]).map((permission) => ({
    permission,
    label: PERMISSION_LABELS[permission],
    profiles: Object.fromEntries(PROFILES.map((p) => [p, PERMISSION_MATRIX[p].includes(permission)])) as Record<Profile, boolean>,
  }));
}

/**
 * Règles d'accès aux projets et aux objets qu'ils contiennent. Elles découlent du rôle tenu
 * sur le projet, pas seulement du profil : elles sont décrites ici telles que le code les applique.
 */
export const PROJECT_RULES: { subject: string; rule: string }[] = [
  {
    subject: "Voir un projet",
    rule: "Administrateur et Direction Générale : tout le portefeuille. Manager : les projets de sa direction. Tous : les projets dont ils sont responsable, chef ou membre de l’équipe.",
  },
  {
    subject: "Modifier un projet",
    rule: "Administrateur, responsable et chef du projet, manager de la direction porteuse. Jamais un compte externe.",
  },
  {
    subject: "Diligences",
    rule: "Le responsable de la diligence la met à jour ; le valideur désigné (ou un membre du comité désigné) la valide ; le chef de projet peut tout reprendre. Un N+1 est escaladé en cas de retard.",
  },
  {
    subject: "Livrables",
    rule: "Le responsable dépose ; le valideur valide ; un livrable validé est verrouillé et ne se rouvre que par le chef de projet, avec un motif.",
  },
  {
    subject: "Incidents",
    rule: "Tout utilisateur interne qui voit le projet déclare ; le responsable de traitement complète l’analyse et résout ; seuls les responsables du projet affectent, clôturent et rouvrent.",
  },
  {
    subject: "Feuilles de temps",
    rule: "Chacun saisit sur les projets dont il est membre, chef ou responsable ; le N+1 valide ou rejette avec un motif et peut rouvrir une fiche validée.",
  },
  {
    subject: "Comptes externes",
    rule: "Uniquement les diligences et documents qui leur sont confiés, dans les projets où ils sont invités, jusqu’à leur date de fin d’accès. Ni export, ni recherche hors de ce périmètre, ni tableau de bord.",
  },
];

export { PROFILE_LABELS };

const DAY = 86_400_000;

/** Revue périodique des accès : comptes à examiner, par motif. */
export async function accessReview({ inactiveDays = 90, expiringDays = 30, now = new Date() } = {}) {
  const inactiveBefore = new Date(now.getTime() - inactiveDays * DAY);
  const today = new Date(now.toISOString().slice(0, 10) + "T00:00:00Z");
  const expiringBy = new Date(today.getTime() + expiringDays * DAY);
  const select = {
    id: true,
    firstName: true,
    lastName: true,
    email: true,
    profile: true,
    lastLoginAt: true,
    createdAt: true,
    accessExpiresAt: true,
    lockedUntil: true,
    organization: { select: { name: true } },
    direction: { select: { code: true } },
  } as const;

  const [inactive, expired, expiring, noManager, locked, admins] = await Promise.all([
    db.user.findMany({
      where: {
        active: true,
        OR: [{ lastLoginAt: { lt: inactiveBefore } }, { lastLoginAt: null, createdAt: { lt: inactiveBefore } }],
      },
      select,
      orderBy: [{ lastLoginAt: { sort: "asc", nulls: "first" } }],
    }),
    db.user.findMany({ where: { active: true, accessExpiresAt: { lt: today } }, select, orderBy: { accessExpiresAt: "asc" } }),
    db.user.findMany({
      where: { active: true, accessExpiresAt: { gte: today, lte: expiringBy } },
      select,
      orderBy: { accessExpiresAt: "asc" },
    }),
    db.user.findMany({
      where: { active: true, managerId: null, profile: { in: ["MANAGER", "UTILISATEUR"] } },
      select,
      orderBy: [{ lastName: "asc" }],
    }),
    db.user.findMany({ where: { active: true, lockedUntil: { gt: now } }, select, orderBy: { lockedUntil: "desc" } }),
    db.user.findMany({ where: { active: true, profile: "ADMIN" }, select, orderBy: [{ lastName: "asc" }] }),
  ]);
  return { inactive, expired, expiring, noManager, locked, admins, inactiveDays, expiringDays };
}

export type ReviewUser = Awaited<ReturnType<typeof accessReview>>["inactive"][number];
