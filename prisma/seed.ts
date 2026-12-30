import "dotenv/config";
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

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
