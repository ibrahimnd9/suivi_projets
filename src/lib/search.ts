import "server-only";
import { db } from "@/lib/db";
import { Prisma } from "@/generated/prisma/client";
import { isExternal } from "@/lib/auth/permissions";
import { visibleProjectsWhere } from "@/lib/projects";
import { externalDocumentWhere, involvedDiligenceWhere } from "@/lib/external";
import { DELIVERABLE_STATUS_LABELS } from "@/lib/deliverable-labels";
import { RISK_STATUS_LABELS } from "@/lib/monitoring";
import { PTBA_ACTIVITY_STATUS_LABELS } from "@/lib/strategy-labels";
import { INCIDENT_SEVERITY_LABELS, INCIDENT_STATUS_LABELS } from "@/lib/incident-labels";
import type { Profile } from "@/generated/prisma/enums";

/**
 * Recherche globale (SF-12).
 *
 * La correspondance (insensible à la casse et aux accents) est faite en SQL sur chaque table ;
 * les droits sont ensuite appliqués par les mêmes filtres que les pages : projets visibles pour
 * un interne, périmètre SF-02 pour un externe. Un résultat n'apparaît donc jamais à quelqu'un
 * qui ne pourrait pas l'ouvrir.
 */

export const SEARCH_TYPES = {
  projets: "Projets",
  diligences: "Diligences",
  livrables: "Livrables",
  documents: "Documents",
  risques: "Risques et problèmes",
  incidents: "Incidents",
  reunions: "Réunions",
  decisions: "Décisions",
  ptba: "Activités PTBA",
} as const;
export type SearchType = keyof typeof SEARCH_TYPES;

/** Types consultables par un externe : ceux de ses onglets (diligences et documents) et ses projets. */
const EXTERNAL_TYPES: SearchType[] = ["projets", "diligences", "documents"];

export const MIN_QUERY_LENGTH = 2;
/** Nombre de résultats par type sur la page générale ; la vue d'un seul type en montre davantage. */
export const PER_TYPE = 5;
export const PER_TYPE_FOCUSED = 50;
/** Plafond des correspondances lues avant filtrage des droits. */
const MATCH_CAP = 2000;

export type SearchHit = {
  id: string;
  title: string;
  subtitle?: string | null;
  context?: string | null;
  badge?: string | null;
  href: string;
  secondaryHref?: { href: string; label: string };
};

export type SearchGroup = { type: SearchType; label: string; total: number; hits: SearchHit[] };

type Viewer = { id: string; profile: Profile; directionId: string | null };

/** Mots de la requête, sans caractères génériques SQL. */
export function searchTerms(query: string) {
  return query
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/[%_\\]/g, ""))
    .filter((t) => t.length > 0)
    .slice(0, 6);
}

/**
 * Identifiants des lignes dont le texte contient chacun des mots (ET logique).
 * `columns` sont des expressions SQL figées dans ce fichier, jamais issues de la saisie.
 */
async function matchIds(table: string, columns: string[], terms: string[]) {
  const haystack = Prisma.raw(`unaccent(lower(concat_ws(' ', ${columns.map((c) => `"${c}"`).join(", ")})))`);
  const conditions = terms.map((t) => Prisma.sql`${haystack} LIKE unaccent(lower(${`%${t}%`}))`);
  const rows = await db.$queryRaw<{ id: string }[]>(
    Prisma.sql`SELECT id FROM ${Prisma.raw(`"${table}"`)} WHERE ${Prisma.join(conditions, " AND ")} LIMIT ${MATCH_CAP}`,
  );
  return rows.map((r) => r.id);
}

const excerpt = (text: string | null | undefined, terms: string[], size = 140) => {
  if (!text) return null;
  const flat = text.replace(/\s+/g, " ").trim();
  const plain = flat.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const positions = terms
    .map((t) => plain.indexOf(t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()))
    .filter((i) => i >= 0);
  if (positions.length === 0) return null;
  const start = Math.max(0, Math.min(...positions) - 40);
  return `${start > 0 ? "…" : ""}${flat.slice(start, start + size)}${start + size < flat.length ? "…" : ""}`;
};

const fmtDate = (d: Date | null | undefined) =>
  d
    ? new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeZone: process.env.APP_TIMEZONE ?? "Africa/Dakar" }).format(d)
    : null;

export async function globalSearch(user: Viewer, query: string, only?: SearchType): Promise<SearchGroup[]> {
  const terms = searchTerms(query);
  if (terms.join("").length < MIN_QUERY_LENGTH) return [];
  const external = isExternal(user);
  const allowed = (Object.keys(SEARCH_TYPES) as SearchType[]).filter(
    (t) => (!external || EXTERNAL_TYPES.includes(t)) && (!only || t === only),
  );
  const take = only ? PER_TYPE_FOCUSED : PER_TYPE;
  const projectScope = visibleProjectsWhere(user);

  const searchers: Record<SearchType, () => Promise<SearchGroup>> = {
    projets: async () => {
      const ids = await matchIds("Project", ["code", "name", "description"], terms);
      const where: Prisma.ProjectWhereInput = { id: { in: ids }, ...projectScope };
      const [total, rows] = await Promise.all([
        db.project.count({ where }),
        db.project.findMany({ where, include: { status: true, direction: true }, orderBy: { code: "asc" }, take }),
      ]);
      return {
        type: "projets",
        label: SEARCH_TYPES.projets,
        total,
        hits: rows.map((p) => ({
          id: p.id,
          title: `${p.code} — ${p.name}`,
          subtitle: p.direction?.name ?? null,
          context: excerpt(p.description, terms),
          badge: p.status.label,
          // Un externe n'a que les onglets Diligences et Documents.
          href: external ? `/projets/${p.id}/diligences` : `/projets/${p.id}`,
        })),
      };
    },

    diligences: async () => {
      const ids = await matchIds("Diligence", ["title", "description", "comment"], terms);
      const where: Prisma.DiligenceWhereInput = external
        ? { id: { in: ids }, ...involvedDiligenceWhere(user.id) }
        : { id: { in: ids }, project: projectScope };
      const [total, rows] = await Promise.all([
        db.diligence.count({ where }),
        db.diligence.findMany({
          where,
          include: { project: { select: { code: true } }, owner: { select: { firstName: true, lastName: true } }, status: true },
          orderBy: [{ dueDate: "asc" }, { title: "asc" }],
          take,
        }),
      ]);
      return {
        type: "diligences",
        label: SEARCH_TYPES.diligences,
        total,
        hits: rows.map((d) => ({
          id: d.id,
          title: d.title,
          subtitle: [d.project.code, d.owner ? `${d.owner.firstName} ${d.owner.lastName}` : null, d.dueDate && `échéance ${fmtDate(d.dueDate)}`]
            .filter(Boolean)
            .join(" · "),
          context: excerpt(d.description, terms) ?? excerpt(d.comment, terms),
          badge: d.status.label,
          href: `/projets/${d.projectId}/diligences/${d.id}`,
        })),
      };
    },

    livrables: async () => {
      const ids = await matchIds("Deliverable", ["name", "description"], terms);
      const where: Prisma.DeliverableWhereInput = { id: { in: ids }, project: projectScope };
      const [total, rows] = await Promise.all([
        db.deliverable.count({ where }),
        db.deliverable.findMany({ where, include: { project: { select: { code: true } } }, orderBy: { name: "asc" }, take }),
      ]);
      return {
        type: "livrables",
        label: SEARCH_TYPES.livrables,
        total,
        hits: rows.map((d) => ({
          id: d.id,
          title: d.name,
          subtitle: [d.project.code, d.dueDate && `prévu le ${fmtDate(d.dueDate)}`].filter(Boolean).join(" · "),
          context: excerpt(d.description, terms),
          badge: DELIVERABLE_STATUS_LABELS[d.status],
          href: `/projets/${d.projectId}/livrables#livrable-${d.id}`,
        })),
      };
    },

    documents: async () => {
      const ids = await matchIds("Document", ["title", "description", "fileName"], terms);
      // Dernière version seulement : les précédentes restent accessibles depuis l'onglet Documents.
      const where: Prisma.DocumentWhereInput = external
        ? { AND: [{ id: { in: ids }, next: null }, externalDocumentWhere(user.id)] }
        : { id: { in: ids }, next: null, project: projectScope };
      const [total, rows] = await Promise.all([
        db.document.count({ where }),
        db.document.findMany({
          where,
          include: { project: { select: { code: true } } },
          orderBy: [{ createdAt: "desc" }],
          take,
        }),
      ]);
      return {
        type: "documents",
        label: SEARCH_TYPES.documents,
        total,
        hits: rows.map((d) => ({
          id: d.id,
          title: d.title,
          subtitle: [d.project.code, d.fileName, `version ${d.version}`, fmtDate(d.createdAt)].filter(Boolean).join(" · "),
          context: excerpt(d.description, terms),
          href: `/projets/${d.projectId}/documents`,
          secondaryHref: { href: `/api/documents/${d.id}`, label: "Télécharger" },
        })),
      };
    },

    risques: async () => {
      const ids = await matchIds("Risk", ["title", "description", "mitigationPlan"], terms);
      const where: Prisma.RiskWhereInput = { id: { in: ids }, project: projectScope };
      const [total, rows] = await Promise.all([
        db.risk.count({ where }),
        db.risk.findMany({ where, include: { project: { select: { code: true } } }, orderBy: { title: "asc" }, take }),
      ]);
      return {
        type: "risques",
        label: SEARCH_TYPES.risques,
        total,
        hits: rows.map((r) => ({
          id: r.id,
          title: r.title,
          subtitle: `${r.project.code} · criticité ${r.probability * r.impact}`,
          context: excerpt(r.description, terms) ?? excerpt(r.mitigationPlan, terms),
          badge: RISK_STATUS_LABELS[r.status],
          href: `/projets/${r.projectId}/risques`,
        })),
      };
    },

    incidents: async () => {
      const ids = await matchIds("Incident", ["code", "title", "description", "impact", "rootCause", "resolution"], terms);
      const where: Prisma.IncidentWhereInput = { id: { in: ids }, project: projectScope };
      const [total, rows] = await Promise.all([
        db.incident.count({ where }),
        db.incident.findMany({ where, include: { project: { select: { code: true } } }, orderBy: { occurredAt: "desc" }, take }),
      ]);
      return {
        type: "incidents",
        label: SEARCH_TYPES.incidents,
        total,
        hits: rows.map((i) => ({
          id: i.id,
          title: `${i.code} — ${i.title}`,
          subtitle: [i.project.code, `survenu le ${fmtDate(i.occurredAt)}`, INCIDENT_SEVERITY_LABELS[i.severity]].join(" · "),
          context: excerpt(i.description, terms) ?? excerpt(i.resolution, terms),
          badge: INCIDENT_STATUS_LABELS[i.status],
          href: `/projets/${i.projectId}/incidents?tous=1#incident-${i.id}`,
        })),
      };
    },

    reunions: async () => {
      const ids = await matchIds("Meeting", ["subject", "location", "minutes"], terms);
      const where: Prisma.MeetingWhereInput = { id: { in: ids }, project: projectScope };
      const [total, rows] = await Promise.all([
        db.meeting.count({ where }),
        db.meeting.findMany({ where, include: { project: { select: { code: true } } }, orderBy: { date: "desc" }, take }),
      ]);
      return {
        type: "reunions",
        label: SEARCH_TYPES.reunions,
        total,
        hits: rows.map((m) => ({
          id: m.id,
          title: m.subject,
          subtitle: [m.project.code, fmtDate(m.date), m.location].filter(Boolean).join(" · "),
          context: excerpt(m.minutes, terms),
          href: `/projets/${m.projectId}/reunions`,
        })),
      };
    },

    decisions: async () => {
      const ids = await matchIds("Decision", ["title", "description"], terms);
      const where: Prisma.DecisionWhereInput = { id: { in: ids }, project: projectScope };
      const [total, rows] = await Promise.all([
        db.decision.count({ where }),
        db.decision.findMany({ where, include: { project: { select: { code: true } } }, orderBy: { decidedAt: "desc" }, take }),
      ]);
      return {
        type: "decisions",
        label: SEARCH_TYPES.decisions,
        total,
        hits: rows.map((d) => ({
          id: d.id,
          title: d.title,
          subtitle: [d.project.code, `décidée le ${fmtDate(d.decidedAt)}`].join(" · "),
          context: excerpt(d.description, terms),
          href: `/projets/${d.projectId}/reunions`,
        })),
      };
    },

    // Le PTBA est ouvert en lecture à tous les internes.
    ptba: async () => {
      const ids = await matchIds("PtbaActivity", ["code", "name", "description"], terms);
      const where: Prisma.PtbaActivityWhereInput = { id: { in: ids } };
      const [total, rows] = await Promise.all([
        db.ptbaActivity.count({ where }),
        db.ptbaActivity.findMany({ where, include: { year: true }, orderBy: [{ year: { year: "desc" } }, { code: "asc" }], take }),
      ]);
      return {
        type: "ptba",
        label: SEARCH_TYPES.ptba,
        total,
        hits: rows.map((a) => ({
          id: a.id,
          title: `${a.code} — ${a.name}`,
          subtitle: a.year.label,
          context: excerpt(a.description, terms),
          badge: PTBA_ACTIVITY_STATUS_LABELS[a.status],
          href: `/ptba/${a.id}`,
        })),
      };
    },
  };

  const groups = await Promise.all(allowed.map((type) => searchers[type]()));
  return groups.filter((g) => g.total > 0 || only === g.type);
}
