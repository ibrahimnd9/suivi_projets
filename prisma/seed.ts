import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import type { RefKind } from "../src/generated/prisma/enums";

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

type Item = [code: string, label: string, color?: string, meta?: Record<string, number | boolean>];

// Valeurs initiales reprises du cahier des charges (modifiables ensuite dans l'administration)
const REFERENTIELS: Record<RefKind, Item[]> = {
  TASK_STATUS: [
    ["A_FAIRE", "À faire", "#9ca3af"],
    ["EN_COURS", "En cours", "#624da0"],
    ["EN_ATTENTE", "En attente", "#f59e0b"],
    ["BLOQUE", "Bloqué", "#ef4444"],
    ["TERMINE", "Terminé", "#10b981", { done: true }],
    ["ANNULE", "Annulé", "#a1a1aa", { done: true, canceled: true }],
  ],
  MEETING_TYPE: [
    ["COPIL", "Comité de pilotage"],
    ["COTECH", "Comité technique"],
    ["EQUIPE", "Réunion d’équipe"],
    ["ATELIER", "Atelier de travail"],
    ["REVUE", "Revue de projet"],
    ["AUTRE", "Autre"],
  ],
  // Circuit de référence du cahier v2.1 : À faire → En cours → Achevée en attente de
  // validation → Validée ou À corriger. Bloquée, Suspendue, Clôturée et Annulée suivent
  // des circuits distincts.
  DILIGENCE_STATUS: [
    ["A_FAIRE", "À faire", "#9ca3af"],
    ["EN_COURS", "En cours", "#624da0"],
    ["ACHEVEE_VALIDATION", "Achevée — en attente de validation", "#3b82f6"],
    ["A_CORRIGER", "À corriger", "#f97316"],
    ["VALIDEE", "Validée", "#10b981", { done: true }],
    ["BLOQUEE", "Bloquée", "#ef4444"],
    ["SUSPENDUE", "Suspendue", "#f59e0b"],
    ["CLOTUREE", "Clôturée", "#047857", { done: true }],
    ["ANNULEE", "Annulée", "#a1a1aa", { done: true, canceled: true }],
  ],
  BUDGET_NATURE: [
    ["PERSONNEL", "Charges de personnel"],
    ["PRESTATION", "Prestations et services"],
    ["EQUIPEMENT", "Équipements"],
    ["MISSION", "Missions et déplacements"],
    ["FORMATION", "Formation"],
    ["FONCTIONNEMENT", "Fonctionnement"],
  ],
  PROJECT_STATUS: [
    ["BROUILLON", "Brouillon", "#9ca3af"],
    ["PREPARATION", "En préparation", "#8b7bc6"],
    ["ATTENTE_VALIDATION", "En attente de validation", "#f59e0b"],
    ["VALIDE", "Validé", "#3b82f6"],
    ["EN_COURS", "En cours", "#624da0"],
    ["EN_PAUSE", "En pause", "#a1a1aa"],
    ["TERMINE", "Terminé", "#10b981", { closed: false, finished: true }],
    ["CLOTURE", "Clôturé", "#047857", { closed: true }],
    ["ABANDONNE", "Abandonné", "#ef4444", { closed: true }],
  ],
  PROJECT_TYPE: [
    ["INTERNE", "Projet interne"],
    ["PARTENARIAT", "Projet de partenariat"],
    ["CONVENTION", "Projet sous convention"],
    ["TRANSFORMATION", "Projet de transformation"],
  ],
  PROJECT_CATEGORY: [
    ["DIGITAL", "Digital & systèmes d’information"],
    ["INFRA", "Infrastructures"],
    ["ORGANISATION", "Organisation & processus"],
    ["RH", "Ressources humaines & formation"],
  ],
  PRIORITY: [
    ["BASSE", "Basse", "#9ca3af", { weight: 1 }],
    ["MOYENNE", "Moyenne", "#3b82f6", { weight: 2 }],
    ["HAUTE", "Haute", "#f59e0b", { weight: 3 }],
    ["CRITIQUE", "Critique", "#ef4444", { weight: 4 }],
  ],
  STRATEGIC_AXIS: [],
  PTBA_BUDGET_NATURE: [
    ["RH", "Ressources humaines"],
    ["PRESTATIONS", "Prestations"],
    ["INVESTISSEMENTS", "Investissements"],
    ["FONCTIONNEMENT", "Fonctionnement"],
  ],
  PTBA_DELIVERABLE_TYPE: [
    ["RAPPORT", "Rapport"],
    ["NOTE", "Note ou note de service"],
    ["CONVENTION", "Convention ou contrat"],
    ["PV", "Procès-verbal"],
    ["DECISION", "Décision ou résolution"],
    ["PROCEDURE", "Procédure, manuel ou politique"],
    ["PLAN", "Plan ou planning"],
    ["APPLICATION", "Application ou solution livrée"],
    ["AUTRE", "Autre"],
  ],
  // Catégories du cahier des spécifications PTBA (§ 6.10)
  PTBA_PREREQUISITE_CATEGORY: [
    ["DECISION", "Décision"],
    ["BUDGET", "Budget"],
    ["RH", "Ressource humaine"],
    ["TECHNIQUE", "Disponibilité technique"],
    ["CONTRACTUALISATION", "Contractualisation"],
    ["PARTENAIRE", "Partenaire externe"],
    ["AUTRE", "Autre"],
  ],
  FUNDING_SOURCE: [
    ["FONDS_PROPRES", "Fonds propres"],
    ["PARTENAIRE", "Financement partenaire"],
    ["SUBVENTION", "Subvention"],
  ],
  ACTIVITY_TYPE: [
    ["REUNION", "Réunion"],
    ["PLANIFICATION", "Planification"],
    ["PRODUCTION", "Production"],
    ["ANALYSE", "Analyse"],
    ["DEVELOPPEMENT", "Développement"],
    ["DEPLACEMENT", "Déplacement"],
    ["FORMATION", "Formation"],
    ["COORDINATION", "Coordination"],
    ["REPORTING", "Reporting"],
    ["ASSISTANCE", "Assistance"],
    ["AUTRE", "Autre"],
  ],
  RISK_CATEGORY: [
    ["STRATEGIQUE", "Stratégique"],
    ["OPERATIONNEL", "Opérationnel"],
    ["FINANCIER", "Financier"],
    ["TECHNIQUE", "Technique"],
    ["JURIDIQUE", "Juridique & conformité"],
    ["RH", "Ressources humaines"],
  ],
  KPI_TYPE: [
    ["NOMBRE", "Nombre"],
    ["POURCENTAGE", "Pourcentage"],
    ["MONTANT", "Montant"],
    ["DELAI", "Délai"],
    ["RATIO", "Ratio"],
    ["QUALITATIF", "Indicateur qualitatif"],
  ],
  DOCUMENT_CATEGORY: [
    ["CONVENTION", "Convention"],
    ["NOTE_CADRAGE", "Note de cadrage"],
    ["TDR", "TDR"],
    ["PLANNING", "Planning"],
    ["COMPTE_RENDU", "Comptes rendus"],
    ["RAPPORT", "Rapports"],
    ["LIVRABLE", "Livrables"],
    ["CORRESPONDANCE", "Correspondances"],
    ["FINANCIER", "Documents financiers"],
    ["TECHNIQUE", "Documents techniques"],
    ["AUTRE", "Autres"],
  ],
};

const DEFAULTS: Partial<Record<RefKind, string>> = {
  TASK_STATUS: "A_FAIRE",
  DILIGENCE_STATUS: "A_FAIRE",
  PROJECT_STATUS: "BROUILLON",
  PRIORITY: "MOYENNE",
  ACTIVITY_TYPE: "PRODUCTION",
};

async function main() {
  // Référentiels : création uniquement des valeurs absentes (les modifications de l'admin sont conservées)
  for (const [kind, items] of Object.entries(REFERENTIELS) as [RefKind, Item[]][]) {
    for (const [index, [code, label, color, meta]] of items.entries()) {
      await db.refItem.upsert({
        where: { kind_code: { kind, code } },
        update: {},
        create: {
          kind,
          code,
          label,
          color: color ?? null,
          meta: meta ?? undefined,
          sortOrder: (index + 1) * 10,
          isDefault: DEFAULTS[kind] === code,
        },
      });
    }
  }

  // Reprise des statuts de diligence antérieurs au cahier v2.1 : les diligences
  // existantes sont repointées, puis l'ancien statut est désactivé sans être supprimé.
  const STATUS_MIGRATION: [string, string][] = [
    ["NON_DEMARREE", "A_FAIRE"],
    ["EN_ATTENTE", "BLOQUEE"],
    ["REALISEE", "VALIDEE"],
  ];
  // Le rang des statuts de diligence traduit le circuit de validation : il est réaligné
  // à chaque initialisation, contrairement aux libellés et couleurs laissés à l'administration.
  for (const [index, [code]] of REFERENTIELS.DILIGENCE_STATUS.entries()) {
    await db.refItem.updateMany({
      where: { kind: "DILIGENCE_STATUS", code },
      data: { sortOrder: (index + 1) * 10 },
    });
  }

  for (const [from, to] of STATUS_MIGRATION) {
    const previous = await db.refItem.findUnique({ where: { kind_code: { kind: "DILIGENCE_STATUS", code: from } } });
    if (!previous) continue;
    const target = await db.refItem.findUnique({ where: { kind_code: { kind: "DILIGENCE_STATUS", code: to } } });
    if (!target) continue;
    const moved = await db.diligence.updateMany({ where: { statusId: previous.id }, data: { statusId: target.id } });
    await db.refItem.update({ where: { id: previous.id }, data: { active: false, isDefault: false } });
    if (moved.count > 0) console.log(`Statut ${from} → ${to} : ${moved.count} diligence(s) reprises.`);
  }

  // Diligences antérieures au lot 2 : sans contribution, leur responsable ne pouvait ni saisir
  // d'avancement ni soumettre, et une diligence « Réalisée » reprise en « Validée » affichait 0 %.
  // Le responsable principal reçoit la contribution unique à 100 %, achevée si la diligence l'est.
  const orphans = await db.diligence.findMany({
    where: { ownerId: { not: null }, contributions: { none: {} } },
    select: { id: true, ownerId: true, closedAt: true, status: { select: { code: true } } },
  });
  for (const diligence of orphans) {
    const done = diligence.status.code === "VALIDEE" || diligence.status.code === "CLOTUREE";
    await db.diligenceContribution.create({
      data: {
        diligenceId: diligence.id,
        userId: diligence.ownerId!,
        weight: 100,
        progress: done ? 100 : 0,
        doneAt: done ? (diligence.closedAt ?? new Date()) : null,
        required: true,
        description: "Réalisation de la diligence",
      },
    });
    await db.diligence.update({ where: { id: diligence.id }, data: { progress: done ? 100 : 0 } });
  }
  if (orphans.length > 0) console.log(`Contributions reprises : ${orphans.length} diligence(s).`);

  // Ordonnancement du planning (SF-05) : le formulaire enregistrait toujours le rang 0, d'où
  // un tri alphabétique « Phase 1, Phase 10, Phase 2 ». Chaque groupe d'éléments frères dont
  // les rangs se répètent est renuméroté par pas de 10 dans l'ordre naturel des libellés.
  // Un groupe déjà ordonné n'est pas touché : la reprise peut être rejouée sans effet.
  // Même règle que src/lib/ordering.ts, recopiée ici : l'image de migration ne contient que prisma/.
  const SORT_STEP = 10;
  const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
  const compareSiblings = (a: { sortOrder: number; name: string }, b: { sortOrder: number; name: string }) =>
    a.sortOrder - b.sortOrder || collator.compare(a.name, b.name);
  const workItems = await db.workItem.findMany({ select: { id: true, projectId: true, parentId: true, name: true, sortOrder: true } });
  const groups = new Map<string, typeof workItems>();
  for (const item of workItems) {
    const key = `${item.projectId}:${item.parentId ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  let renumbered = 0;
  for (const siblings of groups.values()) {
    if (new Set(siblings.map((s) => s.sortOrder)).size === siblings.length) continue;
    siblings.sort(compareSiblings);
    for (const [index, item] of siblings.entries()) {
      await db.workItem.update({ where: { id: item.id }, data: { sortOrder: (index + 1) * SORT_STEP } });
    }
    renumbered += siblings.length;
  }
  if (renumbered > 0) console.log(`Planning : ${renumbered} élément(s) renuméroté(s).`);

  await reprisePtbaStructure();

  // Organisation minimale
  const dg = await db.direction.upsert({
    where: { code: "DG" },
    update: {},
    create: { code: "DG", name: "Direction Générale" },
  });
  await db.pole.upsert({
    where: { code: "PSE" },
    update: {},
    create: { code: "PSE", name: "Pôle Suivi-Évaluation", directionId: dg.id },
  });

  // Administrateur initial
  const email = (process.env.SEED_ADMIN_EMAIL ?? "admin@synap-suivi.local").toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password) throw new Error("SEED_ADMIN_PASSWORD doit être défini.");
  const existing = await db.user.findUnique({ where: { email } });
  if (!existing) {
    await db.user.create({
      data: {
        email,
        firstName: "Administrateur",
        lastName: "SYNAP-SUIVI",
        profile: "ADMIN",
        passwordHash: await bcrypt.hash(password, 12),
        mustChangePassword: true,
        directionId: dg.id,
      },
    });
    console.log(`Compte administrateur créé : ${email}`);
  } else {
    console.log(`Compte administrateur déjà présent : ${email}`);
  }
  await chargerPtbaOfficiel();
  await reprisePtbaDetails();

  console.log("Initialisation terminée.");
}

/**
 * Reprise PTBA (refonte P1, arbitrage A1) : la structure Axe → Objectif → Résultat devient
 * propre à chaque exercice. Pour un exercice qui n'a pas encore de structure, les axes du
 * plan stratégique rattaché, et ceux des résultats utilisés par ses activités, sont copiés
 * avec leurs objectifs et résultats ; les activités sont rattachées à la copie de leur
 * résultat. Une activité sans résultat va dans un résultat « À classer », signalé dans
 * l'assistant. Les anciens codes sont conservés (legacyCode) et chaque correspondance est
 * inscrite au journal. Rejouée, la reprise ne fait rien : seuls les exercices sans structure
 * et les activités sans résultat de l'exercice sont traités.
 * Codification identique à src/lib/ptba-structure.ts, recopiée ici : l'image de migration
 * ne contient que prisma/.
 */
async function reprisePtbaStructure() {
  const years = await db.ptbaYear.findMany({ include: { _count: { select: { axes: true } } }, orderBy: { year: "asc" } });
  for (const year of years) {
    if (!year.startDate || !year.endDate) {
      await db.ptbaYear.update({
        where: { id: year.id },
        data: {
          startDate: year.startDate ?? new Date(Date.UTC(year.year, 0, 1)),
          endDate: year.endDate ?? new Date(Date.UTC(year.year, 11, 31)),
        },
      });
    }
    const pending = await db.ptbaActivity.findMany({
      where: { yearId: year.id, ptbaResultId: null },
      orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
      select: { id: true, code: true, name: true, resultId: true },
    });
    const firstTime = year._count.axes === 0;
    if (pending.length === 0 && (!firstTime || !year.planId)) continue;

    const report = await db.$transaction(async (tx) => {
      const resultMap = new Map<string, { id: string; code: string }>();
      let axes = 0;
      let objectives = 0;
      let results = 0;
      let axisRank = await tx.ptbaAxis.count({ where: { yearId: year.id } });

      if (firstTime) {
        const usedResultIds = pending.map((a) => a.resultId).filter((id): id is string => !!id);
        const usedAxes = await tx.expectedResult.findMany({
          where: { id: { in: usedResultIds } },
          select: { objective: { select: { axisId: true } } },
        });
        const axisIds = [...new Set(usedAxes.map((r) => r.objective.axisId))];
        const legacyAxes = await tx.strategicAxis.findMany({
          where: { OR: [...(year.planId ? [{ planId: year.planId }] : []), { id: { in: axisIds } }] },
          orderBy: [{ plan: { startYear: "asc" } }, { sortOrder: "asc" }, { code: "asc" }],
          include: {
            objectives: {
              orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
              include: { results: { orderBy: [{ sortOrder: "asc" }, { code: "asc" }] } },
            },
          },
        });
        for (const legacyAxis of legacyAxes) {
          axisRank += 1;
          const aCode = String(axisRank);
          const axis = await tx.ptbaAxis.create({
            data: {
              yearId: year.id,
              rank: axisRank,
              code: aCode,
              legacyCode: legacyAxis.code,
              name: legacyAxis.name,
              description: legacyAxis.description,
            },
          });
          axes += 1;
          for (const [oi, legacyObjective] of legacyAxis.objectives.entries()) {
            const oCode = `${aCode}.${oi + 1}`;
            const objective = await tx.ptbaObjective.create({
              data: {
                axisId: axis.id,
                rank: oi + 1,
                code: oCode,
                legacyCode: legacyObjective.code,
                name: legacyObjective.name,
                description: legacyObjective.description,
              },
            });
            objectives += 1;
            for (const [ri, legacyResult] of legacyObjective.results.entries()) {
              const rCode = `${oCode}.${ri + 1}`;
              const result = await tx.ptbaResult.create({
                data: {
                  objectiveId: objective.id,
                  rank: ri + 1,
                  code: rCode,
                  legacyCode: legacyResult.code,
                  statement: legacyResult.description,
                  description: legacyResult.verification ? `Source de vérification : ${legacyResult.verification}` : null,
                },
              });
              results += 1;
              resultMap.set(legacyResult.id, { id: result.id, code: rCode });
            }
          }
        }
      }

      // Activités sans résultat repris : résultat « À classer », créé une seule fois par exercice.
      let unclassified: { id: string; code: string } | null = null;
      const toClassify = pending.filter((a) => !a.resultId || !resultMap.has(a.resultId));
      if (toClassify.length > 0) {
        const existing = await tx.ptbaResult.findFirst({
          where: { objective: { axis: { yearId: year.id, unclassified: true } } },
          select: { id: true, code: true },
        });
        if (existing) {
          unclassified = existing;
        } else {
          axisRank += 1;
          const aCode = String(axisRank);
          const axis = await tx.ptbaAxis.create({
            data: { yearId: year.id, rank: axisRank, code: aCode, name: "À classer", unclassified: true },
          });
          const objective = await tx.ptbaObjective.create({
            data: { axisId: axis.id, rank: 1, code: `${aCode}.1`, name: "À classer" },
          });
          const result = await tx.ptbaResult.create({
            data: {
              objectiveId: objective.id,
              rank: 1,
              code: `${aCode}.1.1`,
              statement: "Activités reprises sans résultat attendu, à reclasser",
            },
          });
          unclassified = { id: result.id, code: result.code };
        }
      }

      // Codes en deux temps : un ancien code peut coïncider avec un nouveau.
      const target = (a: (typeof pending)[number]) => (a.resultId && resultMap.get(a.resultId)) || unclassified!;
      const nextRankByResult = new Map<string, number>();
      for (const result of new Set(pending.map((a) => target(a).id))) {
        const last = await tx.ptbaActivity.aggregate({ where: { ptbaResultId: result }, _max: { rank: true } });
        nextRankByResult.set(result, last._max.rank ?? 0);
      }
      const assignments = pending.map((activity) => {
        const result = target(activity);
        const rank = (nextRankByResult.get(result.id) ?? 0) + 1;
        nextRankByResult.set(result.id, rank);
        return { activity, resultId: result.id, rank, code: `${result.code}.${rank}` };
      });
      for (const { activity } of assignments) {
        await tx.ptbaActivity.update({ where: { id: activity.id }, data: { code: `~${activity.id}` } });
      }
      for (const { activity, resultId, rank, code } of assignments) {
        await tx.ptbaActivity.update({
          where: { id: activity.id },
          data: { ptbaResultId: resultId, rank, code, legacyCode: activity.code },
        });
        await tx.auditLog.create({
          data: {
            userName: "Reprise automatique",
            action: "UPDATE",
            entity: "Activité PTBA",
            entityId: activity.id,
            entityLabel: `${code} — ${activity.name}`,
            field: "Code (reprise de la structure PTBA)",
            oldValue: activity.code,
            newValue: code,
          },
        });
      }
      const summary =
        `${axes} axe(s), ${objectives} objectif(s), ${results} résultat(s) repris ; ` +
        `${assignments.length - toClassify.length} activité(s) rattachée(s), ${toClassify.length} à classer`;
      await tx.auditLog.create({
        data: {
          userName: "Reprise automatique",
          action: "UPDATE",
          entity: "Exercice PTBA",
          entityId: year.id,
          entityLabel: year.label,
          field: "Reprise de la structure PTBA",
          newValue: summary,
        },
      });
      return { summary, assignments };
    });

    console.log(`PTBA ${year.year} : ${report.summary}.`);
    for (const { activity, code } of report.assignments) console.log(`  ${activity.code} → ${code}  ${activity.name}`);
  }
}

// ─── Structure officielle du PTBA 2026 ──────────────────────────────────────

type OfficialActivity = {
  docCode: string;
  name: string;
  quarters: number[];
  livrables: string[];
  responsables: string[];
  prealables: string | null;
};
type OfficialPtba = {
  reference: string;
  year: number;
  label: string;
  axes: {
    code: string;
    name: string;
    objectives: { code: string; name: string; results: { code: string; statement: string; iov: string | null; activities: OfficialActivity[] }[] }[];
  }[];
};

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Recalcule rangs et codes de tout l'exercice, dans l'ordre des rangs (même règle que l'application). */
async function renumberWholeYear(tx: Parameters<Parameters<typeof db.$transaction>[0]>[0], yearId: string) {
  const byRank = [{ rank: "asc" as const }, { createdAt: "asc" as const }];
  const axes = await tx.ptbaAxis.findMany({
    where: { yearId },
    orderBy: byRank,
    include: {
      objectives: {
        orderBy: byRank,
        include: {
          results: {
            orderBy: byRank,
            include: { indicators: { orderBy: byRank }, activities: { orderBy: byRank, select: { id: true, code: true, name: true, rank: true } } },
          },
        },
      },
    },
  });
  type Row = { model: "axis" | "objective" | "result" | "indicator" | "activity"; id: string; rank: number; code: string; old: string; name?: string };
  const rows: Row[] = [];
  axes.forEach((a, ai) => {
    const aCode = String(ai + 1);
    rows.push({ model: "axis", id: a.id, rank: ai + 1, code: aCode, old: a.code });
    a.objectives.forEach((o, oi) => {
      const oCode = `${aCode}.${oi + 1}`;
      rows.push({ model: "objective", id: o.id, rank: oi + 1, code: oCode, old: o.code });
      o.results.forEach((r, ri) => {
        const rCode = `${oCode}.${ri + 1}`;
        rows.push({ model: "result", id: r.id, rank: ri + 1, code: rCode, old: r.code });
        r.indicators.forEach((i, ii) => rows.push({ model: "indicator", id: i.id, rank: ii + 1, code: `${rCode}-IOV${ii + 1}`, old: i.code }));
        r.activities.forEach((c, ci) =>
          rows.push({ model: "activity", id: c.id, rank: ci + 1, code: `${rCode}.${ci + 1}`, old: c.code, name: c.name }),
        );
      });
    });
  });
  const write = (row: Row, data: { rank?: number; code: string }) => {
    switch (row.model) {
      case "axis": return tx.ptbaAxis.update({ where: { id: row.id }, data });
      case "objective": return tx.ptbaObjective.update({ where: { id: row.id }, data });
      case "result": return tx.ptbaResult.update({ where: { id: row.id }, data });
      case "indicator": return tx.ptbaIndicator.update({ where: { id: row.id }, data });
      case "activity": return tx.ptbaActivity.update({ where: { id: row.id }, data });
    }
  };
  const changed = rows.filter((r) => r.old !== r.code);
  for (const row of changed) await write(row, { code: `~${row.id}` });
  for (const row of rows) await write(row, { rank: row.rank, code: row.code });
  return changed.filter((r) => r.model === "activity" && !r.old.startsWith("~"));
}

/**
 * Charge la structure officielle du PTBA 2026 (document « PTBA 2026 SYNAPSYS – v27022026 – VF »,
 * extrait dans prisma/data/ptba-2026.json) dans l'exercice 2026. Une seule fois : l'exercice est
 * marqué par la référence du document sur ses axes.
 *
 * - Axes, objectifs, résultats et IOV prennent les rangs 1, 2, 3… du document ; les codes
 *   produits sont ceux du document (deux numéros erronés du document sont corrigés et
 *   conservés comme ancien code : 3.3.2.1 → 3.3.3.1, 4.3.2.& → 4.3.2.1).
 * - Une activité déjà saisie dans l'exercice et portant le même intitulé est rattachée à sa
 *   place officielle plutôt que dupliquée : son exécution (budget, dépenses, avancement, liens
 *   projets) est conservée.
 * - Les trimestres du document donnent la période (début du premier, fin du dernier). La
 *   direction pilote est retrouvée quand le responsable du document correspond au code ou au
 *   nom d'une direction. Les livrables du document deviennent des livrables (obligatoires,
 *   échéance = fin de l'activité) et ses préalables des préalables à catégoriser ; les unités
 *   responsables sont notées dans la description. Le responsable principal reste à désigner :
 *   la revue de l'assistant le signale.
 * - Les axes repris automatiquement de l'ancien plan stratégique qui restent vides, et le
 *   résultat « À classer » s'il est vide, sont retirés ; les autres sont placés après la
 *   structure officielle.
 */
async function chargerPtbaOfficiel() {
  const file = path.join(process.cwd(), "prisma", "data", "ptba-2026.json");
  let data: OfficialPtba;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    console.log("PTBA officiel : fichier prisma/data/ptba-2026.json absent, chargement ignoré.");
    return;
  }

  let year = await db.ptbaYear.findUnique({ where: { year: data.year } });
  if (year && (await db.ptbaAxis.count({ where: { yearId: year.id, reference: data.reference } })) > 0) return;
  if (!year) {
    year = await db.ptbaYear.create({
      data: {
        year: data.year,
        label: data.label,
        status: "EN_EXECUTION",
        startDate: new Date(Date.UTC(data.year, 0, 1)),
        endDate: new Date(Date.UTC(data.year, 11, 31)),
        comment: `Structure officielle : ${data.reference}.`,
      },
    });
  }
  const yearId = year.id;
  const yearLabel = year.label;

  const directions = await db.direction.findMany({ where: { active: true } });
  const ALIASES: Record<string, string> = { "direction generale": "dg" };
  const findDirection = (units: string[]) => {
    for (const unit of units) {
      const key = normalize(unit);
      const wanted = ALIASES[key] ?? key;
      const found = directions.find((d) => normalize(d.code) === wanted || normalize(d.name) === key);
      if (found) return found.id;
    }
    return null;
  };

  const report = await db.$transaction(
    async (tx) => {
      // Activités déjà présentes hors structure officielle : candidates au rapprochement par intitulé.
      const existing = await tx.ptbaActivity.findMany({
        where: { yearId },
        select: { id: true, name: true, code: true, startDate: true, endDate: true, directionId: true, description: true },
      });
      const byName = new Map<string, (typeof existing)[number]>();
      for (const a of existing) if (!byName.has(normalize(a.name))) byName.set(normalize(a.name), a);

      const others = await tx.ptbaAxis.findMany({ where: { yearId }, orderBy: [{ rank: "asc" }, { createdAt: "asc" }] });
      const shift = data.axes.length;
      for (const [i, axis] of others.entries()) {
        await tx.ptbaAxis.update({ where: { id: axis.id }, data: { rank: shift + i + 1, code: `~${axis.id}` } });
      }

      let created = 0;
      const matched: { id: string; name: string }[] = [];
      let n = 0;
      const tmp = () => `~ptba26-${(n += 1)}`;
      for (const [ai, a] of data.axes.entries()) {
        const axis = await tx.ptbaAxis.create({ data: { yearId, rank: ai + 1, code: tmp(), name: a.name, reference: data.reference } });
        for (const [oi, o] of a.objectives.entries()) {
          const objective = await tx.ptbaObjective.create({ data: { axisId: axis.id, rank: oi + 1, code: tmp(), name: o.name } });
          for (const [ri, r] of o.results.entries()) {
            const result = await tx.ptbaResult.create({ data: { objectiveId: objective.id, rank: ri + 1, code: tmp(), statement: r.statement } });
            const indicator = r.iov
              ? await tx.ptbaIndicator.create({ data: { resultId: result.id, rank: 1, code: tmp(), name: r.iov } })
              : null;
            for (const [ci, act] of r.activities.entries()) {
              const expected = `${r.code}.${ci + 1}`;
              const first = Math.min(...act.quarters);
              const last = Math.max(...act.quarters);
              const startDate = new Date(Date.UTC(data.year, (first - 1) * 3, 1));
              const endDate = new Date(Date.UTC(data.year, last * 3, 0));
              const quarters = { q1: first <= 1 && last >= 1, q2: first <= 2 && last >= 2, q3: first <= 3 && last >= 3, q4: first <= 4 && last >= 4 };
              const description = act.responsables.length ? `Responsable(s) selon le PTBA : ${act.responsables.join(", ")}` : null;
              const details = {
                deliverables: {
                  create: act.livrables.map((title, di) => ({ title, rank: di + 1, mandatory: true, plannedDate: endDate })),
                },
                prerequisites: act.prealables ? { create: [{ description: act.prealables, rank: 1 }] } : undefined,
              };
              const legacyCode = act.docCode !== expected ? act.docCode : null;
              const twin = byName.get(normalize(act.name));
              if (twin) {
                byName.delete(normalize(act.name));
                await tx.ptbaActivity.update({
                  where: { id: twin.id },
                  data: {
                    ptbaResultId: result.id,
                    rank: ci + 1,
                    code: tmp(),
                    ...(!twin.startDate || !twin.endDate ? { startDate, endDate, ...quarters } : {}),
                    ...(twin.directionId ? {} : { directionId: findDirection(act.responsables) }),
                    ...(twin.description ? {} : { description }),
                    ...((await tx.ptbaDeliverable.count({ where: { activityId: twin.id } })) === 0 &&
                    (await tx.ptbaPrerequisite.count({ where: { activityId: twin.id } })) === 0
                      ? details
                      : {}),
                    ...(indicator ? { indicators: { connectOrCreate: { where: { activityId_indicatorId: { activityId: twin.id, indicatorId: indicator.id } }, create: { indicatorId: indicator.id } } } } : {}),
                  },
                });
                matched.push({ id: twin.id, name: twin.name });
                await tx.auditLog.create({
                  data: {
                    userName: "Chargement du PTBA officiel",
                    action: "UPDATE",
                    entity: "Activité PTBA",
                    entityId: twin.id,
                    entityLabel: `${expected} — ${twin.name}`,
                    field: "Code (structure officielle PTBA 2026)",
                    oldValue: twin.code,
                    newValue: expected,
                  },
                });
              } else {
                await tx.ptbaActivity.create({
                  data: {
                    yearId,
                    ptbaResultId: result.id,
                    rank: ci + 1,
                    code: tmp(),
                    legacyCode,
                    name: act.name,
                    description,
                    directionId: findDirection(act.responsables),
                    startDate,
                    endDate,
                    ...quarters,
                    ...details,
                    ...(indicator ? { indicators: { create: { indicatorId: indicator.id } } } : {}),
                  },
                });
                created += 1;
              }
            }
          }
        }
      }

      // Nettoyage : chaînes reprises de l'ancien plan restées vides, résultat « À classer » vide.
      let removed = 0;
      for (const axis of others) {
        if (!axis.legacyCode && !axis.unclassified) continue;
        const used =
          (await tx.ptbaActivity.count({ where: { ptbaResult: { objective: { axisId: axis.id } } } })) +
          (await tx.ptbaIndicator.count({ where: { result: { objective: { axisId: axis.id } } } }));
        if (used > 0) continue;
        await tx.ptbaResult.deleteMany({ where: { objective: { axisId: axis.id } } });
        await tx.ptbaObjective.deleteMany({ where: { axisId: axis.id } });
        await tx.ptbaAxis.delete({ where: { id: axis.id } });
        removed += 1;
      }

      const changes = await renumberWholeYear(tx, yearId);
      for (const c of changes) {
        await tx.auditLog.create({
          data: {
            userName: "Chargement du PTBA officiel",
            action: "UPDATE",
            entity: "Activité PTBA",
            entityId: c.id,
            entityLabel: `${c.code} — ${c.name}`,
            field: "Code (structure officielle PTBA 2026)",
            oldValue: c.old,
            newValue: c.code,
          },
        });
      }
      const summary =
        `${data.axes.length} axes, ${data.axes.reduce((s, a) => s + a.objectives.length, 0)} objectifs, ` +
        `${data.axes.reduce((s, a) => s + a.objectives.reduce((t, o) => t + o.results.length, 0), 0)} résultats chargés ; ` +
        `${created} activité(s) créée(s), ${matched.length} activité(s) existante(s) rattachée(s), ${removed} axe(s) vide(s) retiré(s)`;
      await tx.auditLog.create({
        data: {
          userName: "Chargement du PTBA officiel",
          action: "UPDATE",
          entity: "Exercice PTBA",
          entityId: yearId,
          entityLabel: yearLabel,
          field: "Structure officielle",
          newValue: `${data.reference} : ${summary}`,
        },
      });
      return { summary, matched };
    },
    { timeout: 120_000 },
  );
  console.log(`PTBA ${data.year} officiel : ${report.summary}.`);
  for (const m of report.matched) console.log(`  rattachée : ${m.name}`);
}

/**
 * Reprise P2 : un premier chargement du PTBA 2026 (avant le lot P2) avait recopié livrables et
 * préalables du document dans la description des activités. Ils deviennent de vrais livrables
 * (obligatoires, à produire, échéance = fin de l'activité) et préalables (à catégoriser, non
 * bloquants : à qualifier). Seules les activités de la structure officielle sont concernées ; les
 * lignes converties sont retirées de la description, la reprise ne se rejoue donc pas.
 */
async function reprisePtbaDetails() {
  const activities = await db.ptbaActivity.findMany({
    where: {
      ptbaResult: { objective: { axis: { reference: { not: null } } } },
      OR: [{ description: { contains: "Livrables : " } }, { description: { contains: "Préalables : " } }],
    },
    select: { id: true, code: true, name: true, description: true, endDate: true, _count: { select: { deliverables: true, prerequisites: true } } },
  });
  let converted = 0;
  for (const activity of activities) {
    const lines = (activity.description ?? "").split("\n");
    const deliverables = lines.find((l) => l.startsWith("Livrables : "))?.slice("Livrables : ".length);
    const prerequisite = lines.find((l) => l.startsWith("Préalables : "))?.slice("Préalables : ".length);
    const rest = lines.filter((l) => !l.startsWith("Livrables : ") && !l.startsWith("Préalables : ")).join("\n").trim();
    await db.$transaction(async (tx) => {
      if (deliverables && activity._count.deliverables === 0) {
        const titles = deliverables.split(" ; ").map((t) => t.trim()).filter(Boolean);
        await tx.ptbaDeliverable.createMany({
          data: titles.map((title, i) => ({ activityId: activity.id, title, rank: i + 1, mandatory: true, plannedDate: activity.endDate })),
        });
      }
      if (prerequisite && activity._count.prerequisites === 0) {
        await tx.ptbaPrerequisite.create({ data: { activityId: activity.id, description: prerequisite, rank: 1 } });
      }
      await tx.ptbaActivity.update({ where: { id: activity.id }, data: { description: rest || null } });
      await tx.auditLog.create({
        data: {
          userName: "Reprise automatique",
          action: "UPDATE",
          entity: "Activité PTBA",
          entityId: activity.id,
          entityLabel: `${activity.code} — ${activity.name}`,
          field: "Livrables et préalables (reprise du lot P2)",
          newValue: "Convertis depuis la description",
        },
      });
    });
    converted += 1;
  }
  if (converted > 0) console.log(`PTBA : livrables et préalables repris pour ${converted} activité(s).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
