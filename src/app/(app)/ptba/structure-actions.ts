"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { audit, auditChanges } from "@/lib/audit";
import {
  LEVEL_LABELS,
  codesFrozen,
  nextRank,
  renumberYear,
  structureLocked,
  type StructureLevel,
} from "@/lib/ptba-structure";
import { KPI_FREQUENCY_LABELS } from "@/lib/monitoring";
import { KpiDirection, KpiFrequency } from "@/generated/prisma/enums";
import type { FormState } from "@/components/ui";

const optionalId = z
  .string()
  .optional()
  .transform((v) => (v ? v : null));
const optionalText = z
  .string()
  .optional()
  .transform((v) => (v?.trim() ? v.trim() : null));
const optionalNumber = (message: string) =>
  z
    .string()
    .optional()
    .transform((v) => (v?.trim() ? Number(v.replace(/\s/g, "").replace(",", ".")) : null))
    .refine((v) => v === null || Number.isFinite(v), message);

const SCHEMAS = {
  axe: z.object({
    parentId: z.string().min(1, "Exercice requis."),
    name: z.string().trim().min(2, "Intitulé requis."),
    description: optionalText,
    reference: optionalText,
  }),
  objectif: z.object({
    parentId: z.string().min(1, "Sélectionnez l’axe parent."),
    name: z.string().trim().min(2, "Intitulé requis."),
    description: optionalText,
    priorityId: optionalId,
  }),
  resultat: z.object({
    parentId: z.string().min(1, "Sélectionnez l’objectif parent."),
    statement: z.string().trim().min(5, "Formulez le résultat attendu."),
    description: optionalText,
  }),
  iov: z.object({
    parentId: z.string().min(1, "Sélectionnez le résultat parent."),
    name: z.string().trim().min(2, "Intitulé requis."),
    definition: optionalText,
    unit: z.string().trim().min(1, "Unité requise."),
    baseline: optionalNumber("Valeur de référence invalide."),
    target: optionalNumber("Valeur cible invalide."),
    frequency: z.enum(KpiFrequency),
    direction: z.enum(KpiDirection),
    source: optionalText,
    ownerId: optionalId,
  }),
} as const;

const ENTITY: Record<StructureLevel, string> = {
  axe: "Axe PTBA",
  objectif: "Objectif PTBA",
  resultat: "Résultat PTBA",
  iov: "IOV PTBA",
};

const DIRECTION_LABELS: Record<KpiDirection, string> = { HAUSSE: "Hausse recherchée", BAISSE: "Baisse recherchée" };

function revalidateStructure() {
  revalidatePath("/ptba");
  revalidatePath("/ptba/structure");
  revalidatePath("/ptba/assistant");
}

/** Exercice d'un parent (création) ou d'un élément (modification), pour les contrôles de verrouillage. */
async function yearOfParent(level: StructureLevel, parentId: string) {
  switch (level) {
    case "axe":
      return db.ptbaYear.findUnique({ where: { id: parentId } });
    case "objectif":
      return (await db.ptbaAxis.findUnique({ where: { id: parentId }, include: { year: true } }))?.year ?? null;
    case "resultat":
      return (await db.ptbaObjective.findUnique({ where: { id: parentId }, include: { axis: { include: { year: true } } } }))
        ?.axis.year ?? null;
    case "iov":
      return (
        await db.ptbaResult.findUnique({
          where: { id: parentId },
          include: { objective: { include: { axis: { include: { year: true } } } } },
        })
      )?.objective.axis.year ?? null;
  }
}

type NodeRecord = { id: string; code: string; label: string; parentId: string; yearId: string; values: Record<string, string | null> };

const dec = (v: { toString(): string } | null) => (v === null ? null : String(v));

async function loadNode(level: StructureLevel, id: string): Promise<NodeRecord | null> {
  switch (level) {
    case "axe": {
      const n = await db.ptbaAxis.findUnique({ where: { id } });
      return n && {
        id, code: n.code, label: n.name, parentId: n.yearId, yearId: n.yearId,
        values: { name: n.name, description: n.description, reference: n.reference },
      };
    }
    case "objectif": {
      const n = await db.ptbaObjective.findUnique({ where: { id }, include: { axis: true, priority: true } });
      return n && {
        id, code: n.code, label: n.name, parentId: n.axisId, yearId: n.axis.yearId,
        values: { name: n.name, description: n.description, priority: n.priority?.label ?? null },
      };
    }
    case "resultat": {
      const n = await db.ptbaResult.findUnique({ where: { id }, include: { objective: { include: { axis: true } } } });
      return n && {
        id, code: n.code, label: n.statement, parentId: n.objectiveId, yearId: n.objective.axis.yearId,
        values: { statement: n.statement, description: n.description },
      };
    }
    case "iov": {
      const n = await db.ptbaIndicator.findUnique({
        where: { id },
        include: { owner: true, result: { include: { objective: { include: { axis: true } } } } },
      });
      return n && {
        id, code: n.code, label: n.name, parentId: n.resultId, yearId: n.result.objective.axis.yearId,
        values: {
          name: n.name,
          definition: n.definition,
          unit: n.unit,
          baseline: dec(n.baseline),
          target: dec(n.target),
          frequency: KPI_FREQUENCY_LABELS[n.frequency],
          direction: DIRECTION_LABELS[n.direction],
          source: n.source,
          owner: n.owner ? `${n.owner.firstName} ${n.owner.lastName}` : null,
        },
      };
    }
  }
}

const FIELD_LABELS: Record<string, string> = {
  name: "Intitulé",
  statement: "Formulation",
  description: "Description",
  reference: "Référence documentaire",
  priority: "Priorité",
  definition: "Définition",
  unit: "Unité",
  baseline: "Valeur de référence",
  target: "Valeur cible",
  frequency: "Fréquence",
  direction: "Sens",
  source: "Source de vérification",
  owner: "Responsable de la donnée",
};

/** Création ou modification d'un axe, objectif, résultat ou IOV (le parent ne change pas). */
export async function saveStructureNode(
  level: StructureLevel,
  id: string | null,
  _: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requirePermission("ptba.manage");
  const schema: z.ZodType<Record<string, unknown>> = SCHEMAS[level];
  const parsed = schema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors as Record<string, string[]> };
  const { parentId, ...data } = parsed.data as { parentId: string } & Record<string, unknown>;

  const before = id ? await loadNode(level, id) : null;
  if (id && !before) return { error: "Élément introuvable." };
  const year = await yearOfParent(level, before?.parentId ?? parentId);
  if (!year) return { error: "Élément parent introuvable." };
  if (structureLocked(year.status)) return { error: "Cet exercice est clos : sa structure n’est plus modifiable." };

  if (level === "iov") {
    const d = data as z.infer<typeof SCHEMAS.iov>;
    if (d.baseline !== null && d.target !== null && d.baseline === d.target) {
      return { fieldErrors: { target: ["La cible doit différer de la valeur de référence."] } };
    }
  }

  let nodeId = id;
  if (id) {
    switch (level) {
      case "axe": await db.ptbaAxis.update({ where: { id }, data }); break;
      case "objectif": await db.ptbaObjective.update({ where: { id }, data }); break;
      case "resultat": await db.ptbaResult.update({ where: { id }, data }); break;
      case "iov": await db.ptbaIndicator.update({ where: { id }, data }); break;
    }
  } else {
    nodeId = await db.$transaction(async (tx) => {
      let created: { id: string };
      // Code provisoire : le code définitif est calculé par la renumérotation, dans la même transaction.
      const code = `~${crypto.randomUUID()}`;
      switch (level) {
        case "axe": {
          const rank = nextRank(await tx.ptbaAxis.findMany({ where: { yearId: parentId }, select: { rank: true } }));
          created = await tx.ptbaAxis.create({ data: { ...(data as z.infer<typeof SCHEMAS.axe>), yearId: parentId, rank, code } });
          break;
        }
        case "objectif": {
          const rank = nextRank(await tx.ptbaObjective.findMany({ where: { axisId: parentId }, select: { rank: true } }));
          created = await tx.ptbaObjective.create({ data: { ...(data as z.infer<typeof SCHEMAS.objectif>), axisId: parentId, rank, code } });
          break;
        }
        case "resultat": {
          const rank = nextRank(await tx.ptbaResult.findMany({ where: { objectiveId: parentId }, select: { rank: true } }));
          created = await tx.ptbaResult.create({ data: { ...(data as z.infer<typeof SCHEMAS.resultat>), objectiveId: parentId, rank, code } });
          break;
        }
        case "iov": {
          const rank = nextRank(await tx.ptbaIndicator.findMany({ where: { resultId: parentId }, select: { rank: true } }));
          created = await tx.ptbaIndicator.create({ data: { ...(data as z.infer<typeof SCHEMAS.iov>), resultId: parentId, rank, code } });
          break;
        }
      }
      await renumberYear(tx, year.id, !codesFrozen(year.status));
      return created.id;
    });
  }

  const after = await loadNode(level, nodeId!);
  if (before && after) {
    await auditChanges({ actor: user, entity: ENTITY[level], entityId: nodeId!, entityLabel: `${after.code} — ${after.label}` }, before.values, after.values, FIELD_LABELS);
  } else if (after) {
    await audit({ actor: user, action: "CREATE", entity: ENTITY[level], entityId: nodeId!, entityLabel: `${after.code} — ${after.label}` });
  }
  revalidateStructure();
  return { success: id ? `${LEVEL_LABELS[level]} ${after?.code} mis à jour.` : `${LEVEL_LABELS[level]} ${after?.code} créé.` };
}

type MovableLevel = StructureLevel | "activite";

async function siblingsOf(level: MovableLevel, id: string) {
  switch (level) {
    case "axe": {
      const n = await db.ptbaAxis.findUnique({ where: { id }, include: { year: true } });
      if (!n) return null;
      return { year: n.year, siblings: await db.ptbaAxis.findMany({ where: { yearId: n.yearId }, orderBy: [{ rank: "asc" }, { createdAt: "asc" }] }) };
    }
    case "objectif": {
      const n = await db.ptbaObjective.findUnique({ where: { id }, include: { axis: { include: { year: true } } } });
      if (!n) return null;
      return { year: n.axis.year, siblings: await db.ptbaObjective.findMany({ where: { axisId: n.axisId }, orderBy: [{ rank: "asc" }, { createdAt: "asc" }] }) };
    }
    case "resultat": {
      const n = await db.ptbaResult.findUnique({ where: { id }, include: { objective: { include: { axis: { include: { year: true } } } } } });
      if (!n) return null;
      return { year: n.objective.axis.year, siblings: await db.ptbaResult.findMany({ where: { objectiveId: n.objectiveId }, orderBy: [{ rank: "asc" }, { createdAt: "asc" }] }) };
    }
    case "iov": {
      const n = await db.ptbaIndicator.findUnique({ where: { id }, include: { result: { include: { objective: { include: { axis: { include: { year: true } } } } } } } });
      if (!n) return null;
      return { year: n.result.objective.axis.year, siblings: await db.ptbaIndicator.findMany({ where: { resultId: n.resultId }, orderBy: [{ rank: "asc" }, { createdAt: "asc" }] }) };
    }
    case "activite": {
      const n = await db.ptbaActivity.findUnique({ where: { id }, include: { year: true } });
      if (!n || !n.ptbaResultId) return null;
      return { year: n.year, siblings: await db.ptbaActivity.findMany({ where: { ptbaResultId: n.ptbaResultId }, orderBy: [{ rank: "asc" }, { createdAt: "asc" }] }) };
    }
  }
}

/** Monte ou descend un élément parmi ses frères ; tous les codes de l'exercice sont recalculés. */
export async function moveStructureNode(level: MovableLevel, id: string, direction: "up" | "down") {
  const user = await requirePermission("ptba.manage");
  const found = await siblingsOf(level, id);
  if (!found || codesFrozen(found.year.status)) return;
  const index = found.siblings.findIndex((s) => s.id === id);
  const other = found.siblings[direction === "up" ? index - 1 : index + 1];
  if (index < 0 || !other) return;
  const current = found.siblings[index];

  await db.$transaction(async (tx) => {
    const setRank = (rowId: string, rank: number) => {
      switch (level) {
        case "axe": return tx.ptbaAxis.update({ where: { id: rowId }, data: { rank } });
        case "objectif": return tx.ptbaObjective.update({ where: { id: rowId }, data: { rank } });
        case "resultat": return tx.ptbaResult.update({ where: { id: rowId }, data: { rank } });
        case "iov": return tx.ptbaIndicator.update({ where: { id: rowId }, data: { rank } });
        case "activite": return tx.ptbaActivity.update({ where: { id: rowId }, data: { rank } });
      }
    };
    // Rangs compactés d'abord : deux frères peuvent partager un rang après une reprise.
    for (const [i, sibling] of found.siblings.entries()) await setRank(sibling.id, i + 1);
    await setRank(current.id, direction === "up" ? index : index + 2);
    await setRank(other.id, index + 1);
    await renumberYear(tx, found.year.id, true);
  });
  await audit({
    actor: user,
    action: "UPDATE",
    entity: level === "activite" ? "Activité PTBA" : ENTITY[level],
    entityId: id,
    entityLabel: "code" in current ? String(current.code) : id,
    field: "Ordre",
    newValue: direction === "up" ? "Monté d’un rang" : "Descendu d’un rang",
  });
  revalidateStructure();
}

/** Active ou désactive un élément : inactif, il n'est plus proposé dans les listes de rattachement. */
export async function toggleStructureNode(level: StructureLevel, id: string) {
  const user = await requirePermission("ptba.manage");
  const node = await loadNode(level, id);
  if (!node) return;
  const year = await db.ptbaYear.findUnique({ where: { id: node.yearId } });
  if (!year || structureLocked(year.status)) return;
  let active = false;
  switch (level) {
    case "axe": active = !(await db.ptbaAxis.findUniqueOrThrow({ where: { id } })).active; await db.ptbaAxis.update({ where: { id }, data: { active } }); break;
    case "objectif": active = !(await db.ptbaObjective.findUniqueOrThrow({ where: { id } })).active; await db.ptbaObjective.update({ where: { id }, data: { active } }); break;
    case "resultat": active = !(await db.ptbaResult.findUniqueOrThrow({ where: { id } })).active; await db.ptbaResult.update({ where: { id }, data: { active } }); break;
    case "iov": active = !(await db.ptbaIndicator.findUniqueOrThrow({ where: { id } })).active; await db.ptbaIndicator.update({ where: { id }, data: { active } }); break;
  }
  await audit({
    actor: user,
    action: "UPDATE",
    entity: ENTITY[level],
    entityId: id,
    entityLabel: `${node.code} — ${node.label}`,
    field: "Statut",
    oldValue: active ? "Inactif" : "Actif",
    newValue: active ? "Actif" : "Inactif",
  });
  revalidateStructure();
}

/**
 * Supprime un élément sans descendance ni utilisation. Un élément utilisé se désactive
 * plutôt qu'il ne se supprime : son historique reste lisible.
 */
export async function deleteStructureNode(level: StructureLevel, id: string): Promise<FormState> {
  const user = await requirePermission("ptba.manage");
  const node = await loadNode(level, id);
  if (!node) return { error: "Élément introuvable." };
  const year = await db.ptbaYear.findUnique({ where: { id: node.yearId } });
  if (!year || structureLocked(year.status)) return { error: "Cet exercice est clos." };

  const used =
    level === "axe" ? await db.ptbaObjective.count({ where: { axisId: id } })
    : level === "objectif" ? await db.ptbaResult.count({ where: { objectiveId: id } })
    : level === "resultat"
      ? (await db.ptbaIndicator.count({ where: { resultId: id } })) + (await db.ptbaActivity.count({ where: { ptbaResultId: id } }))
      : await db.ptbaActivityIndicator.count({ where: { indicatorId: id } });
  if (used > 0) {
    return { error: "Cet élément a des éléments rattachés : désactivez-le plutôt que de le supprimer." };
  }

  await db.$transaction(async (tx) => {
    switch (level) {
      case "axe": await tx.ptbaAxis.delete({ where: { id } }); break;
      case "objectif": await tx.ptbaObjective.delete({ where: { id } }); break;
      case "resultat": await tx.ptbaResult.delete({ where: { id } }); break;
      case "iov": await tx.ptbaIndicator.delete({ where: { id } }); break;
    }
    await renumberYear(tx, year.id, !codesFrozen(year.status));
  });
  await audit({ actor: user, action: "DELETE", entity: ENTITY[level], entityId: id, entityLabel: `${node.code} — ${node.label}` });
  revalidateStructure();
  return { success: `${LEVEL_LABELS[level]} ${node.code} supprimé.` };
}

// ─── Duplication d'un exercice ──────────────────────────────────────────────

const duplicateSchema = z.object({
  year: z.coerce.number().int().min(2000, "Année invalide.").max(2100, "Année invalide."),
  label: z.string().trim().min(2, "Intitulé requis."),
});

const shiftYears = (date: Date | null, years: number) => {
  if (!date) return null;
  const shifted = new Date(date);
  shifted.setUTCFullYear(shifted.getUTCFullYear() + years);
  return shifted;
};

/**
 * Prépare un nouvel exercice à partir d'un exercice existant (§ 5.2) : structure, IOV et activités
 * sont copiés, dates décalées d'autant d'années ; ni réalisations, ni dépenses, ni statuts
 * d'exécution, ni liens projets, ni valeurs de référence et cibles des IOV (à fixer pour le
 * nouvel exercice). Le budget prévu est repris comme point de départ.
 */
export async function duplicatePtbaYear(sourceId: string, _: FormState, formData: FormData): Promise<FormState> {
  const user = await requirePermission("ptba.manage");
  const parsed = duplicateSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { fieldErrors: z.flattenError(parsed.error).fieldErrors };
  const { year: targetYear, label } = parsed.data;

  const source = await db.ptbaYear.findUnique({ where: { id: sourceId }, include: { copy: true } });
  if (!source) return { error: "Exercice introuvable." };
  if (source.copy) return { error: `Cet exercice a déjà été dupliqué (${source.copy.label}).` };
  if (await db.ptbaYear.findUnique({ where: { year: targetYear } })) return { fieldErrors: { year: [`L’exercice ${targetYear} existe déjà.`] } };
  const delta = targetYear - source.year;

  const axes = await db.ptbaAxis.findMany({
    where: { yearId: sourceId, unclassified: false },
    orderBy: [{ rank: "asc" }, { createdAt: "asc" }],
    include: {
      objectives: {
        orderBy: [{ rank: "asc" }, { createdAt: "asc" }],
        include: {
          results: {
            orderBy: [{ rank: "asc" }, { createdAt: "asc" }],
            include: {
              indicators: { orderBy: [{ rank: "asc" }, { createdAt: "asc" }] },
              activities: {
                orderBy: [{ rank: "asc" }, { createdAt: "asc" }],
                include: {
                  indicators: true,
                  roles: { where: { endDate: null } },
                  budgetLines: true,
                  deliverables: { orderBy: { rank: "asc" } },
                  prerequisites: { orderBy: { rank: "asc" } },
                },
              },
            },
          },
        },
      },
    },
  });

  const created = await db.$transaction(
    async (tx) => {
      const year = await tx.ptbaYear.create({
        data: {
          year: targetYear,
          label,
          planId: source.planId,
          sourceYearId: source.id,
          status: "PREPARATION",
          startDate: shiftYears(source.startDate, delta) ?? new Date(Date.UTC(targetYear, 0, 1)),
          endDate: shiftYears(source.endDate, delta) ?? new Date(Date.UTC(targetYear, 11, 31)),
          comment: `Préparé à partir de ${source.label}.`,
        },
      });
      let n = 0;
      const tmp = () => `~dup${(n += 1)}`;
      for (const a of axes) {
        const axis = await tx.ptbaAxis.create({
          data: { yearId: year.id, rank: a.rank, code: tmp(), name: a.name, description: a.description, reference: a.reference, active: a.active },
        });
        for (const o of a.objectives) {
          const objective = await tx.ptbaObjective.create({
            data: { axisId: axis.id, rank: o.rank, code: tmp(), name: o.name, description: o.description, priorityId: o.priorityId, active: o.active },
          });
          for (const r of o.results) {
            const result = await tx.ptbaResult.create({
              data: { objectiveId: objective.id, rank: r.rank, code: tmp(), statement: r.statement, description: r.description, active: r.active },
            });
            const indicatorMap = new Map<string, string>();
            for (const i of r.indicators) {
              const indicator = await tx.ptbaIndicator.create({
                data: {
                  resultId: result.id, rank: i.rank, code: tmp(), name: i.name, definition: i.definition, unit: i.unit,
                  frequency: i.frequency, direction: i.direction, source: i.source, ownerId: i.ownerId, active: i.active,
                },
              });
              indicatorMap.set(i.id, indicator.id);
            }
            for (const act of r.activities) {
              await tx.ptbaActivity.create({
                data: {
                  yearId: year.id,
                  ptbaResultId: result.id,
                  rank: act.rank,
                  code: tmp(),
                  name: act.name,
                  description: act.description,
                  ownerId: act.ownerId,
                  directionId: act.directionId,
                  priorityId: act.priorityId,
                  startDate: shiftYears(act.startDate, delta),
                  endDate: shiftYears(act.endDate, delta),
                  q1: act.q1, q2: act.q2, q3: act.q3, q4: act.q4,
                  budgetLines: {
                    create: act.budgetLines.map((l) => ({
                      natureId: l.natureId, planned: l.planned, q1: l.q1, q2: l.q2, q3: l.q3, q4: l.q4,
                      source: `Repris de ${source.label}`,
                    })),
                  },
                  // Rôles en cours repris, à la date de début du nouvel exercice
                  roles: {
                    create: act.roles.map((r) => ({
                      userId: r.userId, role: r.role, startDate: year.startDate ?? new Date(Date.UTC(targetYear, 0, 1)), assignedById: user.id,
                    })),
                  },
                  // Livrables et préalables repris comme points de départ : statuts, preuves et dates réelles remis à zéro
                  deliverables: {
                    create: act.deliverables.map((d) => ({
                      rank: d.rank, title: d.title, description: d.description, typeId: d.typeId, mandatory: d.mandatory,
                      plannedDate: shiftYears(d.plannedDate, delta), producerId: d.producerId, validatorId: d.validatorId,
                    })),
                  },
                  prerequisites: {
                    create: act.prerequisites.map((p) => ({
                      rank: p.rank, description: p.description, categoryId: p.categoryId, blocking: p.blocking,
                      ownerId: p.ownerId, expectedDate: shiftYears(p.expectedDate, delta),
                    })),
                  },
                  indicators: {
                    create: act.indicators
                      .filter((link) => indicatorMap.has(link.indicatorId))
                      .map((link) => ({ indicatorId: indicatorMap.get(link.indicatorId)! })),
                  },
                },
              });
            }
          }
        }
      }
      await renumberYear(tx, year.id, true);
      return year;
    },
    { timeout: 60_000 },
  );

  await audit({
    actor: user,
    action: "CREATE",
    entity: "Exercice PTBA",
    entityId: created.id,
    entityLabel: created.label,
    field: "Duplication",
    newValue: `Structure reprise de ${source.label}`,
  });
  revalidateStructure();
  return { success: `${created.label} préparé à partir de ${source.label}. Renseignez les cibles des IOV et ajustez les activités.` };
}
