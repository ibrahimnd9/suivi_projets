import "server-only";
import type { Profile, TeamKind } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { accessBlockedReason } from "@/lib/auth/permissions";

export const TEAM_KIND_LABELS: Record<TeamKind, string> = {
  EQUIPE: "Équipe",
  COMITE: "Comité",
};

type Person = {
  active: boolean;
  profile: Profile;
  accessExpiresAt: Date | null;
  organization?: { active: boolean } | null;
};

/** Membre qui peut recevoir une affectation : compte actif, accès en cours (SF-02). */
export const isUsableMember = (user: Person, now = new Date()) => user.active && !accessBlockedReason(user, now);

const memberUser = { include: { organization: { select: { active: true } } } } as const;

/** Équipes et comités actifs, avec leurs membres, pour les listes de choix. */
export async function activeTeams(kind?: TeamKind) {
  return db.team.findMany({
    where: { active: true, ...(kind ? { kind } : {}) },
    orderBy: { name: "asc" },
    include: { members: { include: { user: memberUser } } },
  });
}

/**
 * Membres d'un comité habilités à valider une diligence : comptes internes actifs,
 * à l'exclusion du responsable principal, qui ne valide jamais son propre travail.
 */
export function committeeValidators(
  members: { userId: string; user: { active: boolean; profile: string } }[],
  ownerId: string | null,
) {
  return members.filter((m) => m.user.active && m.user.profile !== "EXTERNE" && m.userId !== ownerId).map((m) => m.userId);
}

/**
 * Répartit `total` % en `count` parts égales arrondies au centième ; la dernière part absorbe
 * l'écart d'arrondi pour que la somme tombe juste.
 */
export function equalShares(total: number, count: number): number[] {
  if (count <= 0) return [];
  const base = Math.floor((total / count) * 100) / 100;
  const shares = Array.from({ length: count }, () => base);
  shares[count - 1] = Math.round((total - base * (count - 1)) * 100) / 100;
  return shares;
}

/** « Comité de pilotage » reste tel quel ; « Audit » devient « Comité Audit ». */
export const committeeLabel = (name: string) => (/^comit[ée]/i.test(name) ? name : `Comité ${name}`);

/** Préfixe des comités dans les listes de choix du validateur (individu ou comité). */
export const COMMITTEE_PREFIX = "comite:";

/** Traduit la valeur d'une liste de choix en validateur individuel ou en comité valideur. */
export function parseValidatorChoice(raw: FormDataEntryValue | null) {
  const value = String(raw ?? "").trim();
  if (value.startsWith(COMMITTEE_PREFIX)) {
    return { validatorId: null, validatorTeamId: value.slice(COMMITTEE_PREFIX.length) || null };
  }
  return { validatorId: value || null, validatorTeamId: null };
}

export const validatorChoiceValue = (d: { validatorId: string | null; validatorTeamId?: string | null }) =>
  d.validatorTeamId ? `${COMMITTEE_PREFIX}${d.validatorTeamId}` : (d.validatorId ?? "");

/**
 * Contrôle un validateur désigné (SF-06 bis, SF-04) et retourne son libellé, ou un motif de refus.
 * Individu : interne, actif, distinct du responsable. Comité : actif, et au moins un membre
 * interne actif autre que le responsable pour pouvoir valider.
 */
export async function checkValidatorChoice(
  choice: { validatorId: string | null; validatorTeamId: string | null },
  ownerId: string | null,
): Promise<{ error: string } | { label: string | null }> {
  if (choice.validatorTeamId) {
    const team = await db.team.findUnique({
      where: { id: choice.validatorTeamId },
      include: { members: { include: { user: { select: { active: true, profile: true } } } } },
    });
    if (!team || team.kind !== "COMITE") return { error: "Comité introuvable." };
    if (!team.active) return { error: "Ce comité est désactivé." };
    if (committeeValidators(team.members, ownerId).length === 0) {
      return { error: "Ce comité ne compte aucun membre habilité à valider, hors responsable principal." };
    }
    return { label: committeeLabel(team.name) };
  }
  if (!choice.validatorId) return { label: null };
  if (choice.validatorId === ownerId) return { error: "Le validateur doit être distinct du responsable principal." };
  const user = await db.user.findUnique({
    where: { id: choice.validatorId },
    select: { firstName: true, lastName: true, profile: true, active: true },
  });
  if (!user || !user.active) return { error: "Validateur introuvable ou désactivé." };
  if (user.profile === "EXTERNE") return { error: "Un utilisateur externe ne peut pas être validateur." };
  return { label: `${user.firstName} ${user.lastName}` };
}
