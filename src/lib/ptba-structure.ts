import "server-only";
import { db } from "@/lib/db";
import { activityAtRisk } from "@/lib/ptba";
import type { Prisma } from "@/generated/prisma/client";
import type { PtbaYearStatus } from "@/generated/prisma/enums";

/**
 * Structure hiérarchique d'un exercice PTBA (refonte P1).
 *
 * Codification (arbitrage A2) : le code d'un élément est dérivé de son rang parmi ses frères —
 * axe 1, objectif 1.3, résultat 1.3.1, IOV 1.3.1-IOV1, activité 1.3.1.1. Tant que l'exercice
 * n'est pas approuvé, les rangs sont compactés et les codes recalculés à chaque création,
 * déplacement ou suppression. Une fois approuvé, les codes sont figés : un nouvel élément
 * prend le rang suivant et aucune suppression ne décale les autres.
 */

export type Tx = Prisma.TransactionClient;
export type StructureLevel = "axe" | "objectif" | "resultat" | "iov";

export const LEVEL_LABELS: Record<StructureLevel, string> = {
  axe: "Axe stratégique",
  objectif: "Objectif",
  resultat: "Résultat attendu",
  iov: "IOV",
};

/** Statuts à partir desquels le PTBA est approuvé : codes figés, déplacements interdits. */
const FROZEN_STATUSES: PtbaYearStatus[] = ["SOUMIS_CA", "EN_EXECUTION", "CLOS"];

export const codesFrozen = (status: PtbaYearStatus) => FROZEN_STATUSES.includes(status);
/** Un exercice clos n'est plus modifiable. */
export const structureLocked = (status: PtbaYearStatus) => status === "CLOS";

export const axisCode = (rank: number) => String(rank);
export const childCode = (parentCode: string, rank: number) => `${parentCode}.${rank}`;
export const indicatorCode = (resultCode: string, rank: number) => `${resultCode}-IOV${rank}`;

const byRank = [{ rank: "asc" as const }, { createdAt: "asc" as const }];

/** Rang à donner à un nouvel élément : après le dernier de ses frères. */
export const nextRank = (siblings: { rank: number }[]) => siblings.reduce((max, s) => Math.max(max, s.rank), 0) + 1;

type Change = { model: "axis" | "objective" | "result" | "indicator" | "activity"; id: string; rank: number; code: string };

/**
 * Recalcule rangs et codes de tout l'exercice. `compact` renumérote les frères 1, 2, 3…
 * (exercice non approuvé). Les codes sont écrits en deux temps pour ne jamais heurter la
 * contrainte d'unicité quand deux éléments échangent leurs codes.
 */
export async function renumberYear(tx: Tx, yearId: string, compact: boolean) {
  const axes = await tx.ptbaAxis.findMany({
    where: { yearId },
    orderBy: byRank,
    include: {
      objectives: {
        orderBy: byRank,
        include: {
          results: {
            orderBy: byRank,
            include: {
              indicators: { orderBy: byRank, select: { id: true, rank: true, code: true } },
              activities: { orderBy: byRank, select: { id: true, rank: true, code: true } },
            },
          },
        },
      },
    },
  });

  const changes: Change[] = [];
  const plan = (model: Change["model"], node: { id: string; rank: number; code: string }, rank: number, code: string) => {
    if (node.rank !== rank || node.code !== code) changes.push({ model, id: node.id, rank, code });
  };
  const rankOf = (node: { rank: number }, index: number) => (compact ? index + 1 : node.rank);

  axes.forEach((axis, ai) => {
    const aRank = rankOf(axis, ai);
    const aCode = axisCode(aRank);
    plan("axis", axis, aRank, aCode);
    axis.objectives.forEach((objective, oi) => {
      const oRank = rankOf(objective, oi);
      const oCode = childCode(aCode, oRank);
      plan("objective", objective, oRank, oCode);
      objective.results.forEach((result, ri) => {
        const rRank = rankOf(result, ri);
        const rCode = childCode(oCode, rRank);
        plan("result", result, rRank, rCode);
        result.indicators.forEach((indicator, ii) => {
          const iRank = rankOf(indicator, ii);
          plan("indicator", indicator, iRank, indicatorCode(rCode, iRank));
        });
        result.activities.forEach((activity, ci) => {
          const cRank = rankOf(activity, ci);
          plan("activity", activity, cRank, childCode(rCode, cRank));
        });
      });
    });
  });

  const write = (change: Change, data: { rank?: number; code: string }) => {
    switch (change.model) {
      case "axis":
        return tx.ptbaAxis.update({ where: { id: change.id }, data });
      case "objective":
        return tx.ptbaObjective.update({ where: { id: change.id }, data });
      case "result":
        return tx.ptbaResult.update({ where: { id: change.id }, data });
      case "indicator":
        return tx.ptbaIndicator.update({ where: { id: change.id }, data });
      case "activity":
        return tx.ptbaActivity.update({ where: { id: change.id }, data });
    }
  };
  for (const change of changes) await write(change, { code: `~${change.id}` });
  for (const change of changes) await write(change, { rank: change.rank, code: change.code });
  return changes.length;
}

/** Arborescence complète d'un exercice, dans l'ordre des codes. */
export async function loadStructure(yearId: string) {
  return db.ptbaAxis.findMany({
    where: { yearId },
    orderBy: byRank,
    include: {
      objectives: {
        orderBy: byRank,
        include: {
          priority: true,
          results: {
            orderBy: byRank,
            include: {
              indicators: { orderBy: byRank, include: { owner: true, _count: { select: { activities: true } } } },
              activities: {
                orderBy: byRank,
                include: {
                  owner: true,
                  direction: true,
                  projectLinks: { include: { project: { select: { progress: true } } } },
                  budgetLines: { select: { planned: true } },
                  prerequisites: { select: { blocking: true, status: true, expectedDate: true } },
                  _count: { select: { deliverables: true } },
                },
              },
            },
          },
        },
      },
    },
  });
}

export type Structure = Awaited<ReturnType<typeof loadStructure>>;

/** Résultats sélectionnables pour une activité : actifs, et toute leur ascendance active. */
export function selectableResults(structure: Structure) {
  return structure.flatMap((axis) =>
    axis.objectives.flatMap((objective) =>
      objective.results
        .filter((result) => axis.active && objective.active && result.active)
        .map((result) => ({
          id: result.id,
          code: result.code,
          label: `${result.code} — ${result.statement}`,
          group: `${axis.code}. ${axis.name}`,
          indicators: result.indicators
            .filter((i) => i.active)
            .map((i) => ({ id: i.id, label: `${i.code} — ${i.name}` })),
        })),
    ),
  );
}

export type ReviewIssue = { level: "bloquant" | "attention"; message: string; href?: string };

/**
 * Contrôles de la revue (étape 9 de l'assistant) : niveaux sans enfant, activités incomplètes,
 * IOV sans cible. Rien n'est corrigé automatiquement.
 */
export function reviewStructure(
  structure: Structure,
  year: { startDate: Date | null; endDate: Date | null },
): ReviewIssue[] {
  const issues: ReviewIssue[] = [];
  if (!year.startDate || !year.endDate) issues.push({ level: "bloquant", message: "Les dates de l’exercice ne sont pas renseignées." });
  if (structure.length === 0) issues.push({ level: "bloquant", message: "Aucun axe stratégique." });
  for (const axis of structure) {
    if (axis.unclassified) {
      const count = axis.objectives.flatMap((o) => o.results).reduce((n, r) => n + r.activities.length, 0);
      if (count > 0) {
        issues.push({
          level: "bloquant",
          message: `${count} activité(s) reprise(s) sans résultat attendu, à reclasser (axe ${axis.code} « ${axis.name} »).`,
        });
      }
      continue;
    }
    if (!axis.active) continue;
    if (axis.objectives.length === 0) issues.push({ level: "bloquant", message: `L’axe ${axis.code} n’a aucun objectif.` });
    for (const objective of axis.objectives.filter((o) => o.active)) {
      if (objective.results.length === 0) issues.push({ level: "bloquant", message: `L’objectif ${objective.code} n’a aucun résultat attendu.` });
      for (const result of objective.results.filter((r) => r.active)) {
        if (result.indicators.length === 0) issues.push({ level: "attention", message: `Le résultat ${result.code} n’a aucun IOV.` });
        if (result.activities.length === 0) issues.push({ level: "attention", message: `Le résultat ${result.code} n’a aucune activité.` });
        for (const indicator of result.indicators.filter((i) => i.active)) {
          if (indicator.target === null) issues.push({ level: "attention", message: `L’IOV ${indicator.code} n’a pas de valeur cible (non renseignée).` });
        }
        for (const activity of result.activities) {
          const missing = [
            !activity.directionId && "direction pilote",
            !activity.ownerId && "responsable principal",
            (!activity.startDate || !activity.endDate) && "dates",
          ].filter(Boolean);
          if (missing.length > 0) {
            issues.push({
              level: "bloquant",
              message: `Activité ${activity.code} : ${missing.join(", ")} à renseigner.`,
              href: `/ptba/${activity.id}`,
            });
          }
          if (
            activity.startDate &&
            activity.endDate &&
            year.startDate &&
            year.endDate &&
            (activity.startDate < year.startDate || activity.endDate > year.endDate)
          ) {
            issues.push({ level: "bloquant", message: `Activité ${activity.code} : dates hors de l’exercice.`, href: `/ptba/${activity.id}` });
          }
          if (activity.owner && !activity.owner.active) {
            issues.push({
              level: "bloquant",
              message: `Activité ${activity.code} : le responsable principal (${activity.owner.firstName} ${activity.owner.lastName}) a un compte désactivé, à réaffecter.`,
              href: `/ptba/${activity.id}`,
            });
          }
          if (activityAtRisk(activity)) {
            issues.push({ level: "attention", message: `Activité ${activity.code} : préalable bloquant non levé.`, href: `/ptba/${activity.id}` });
          }
        }
      }
    }
  }
  return issues;
}
