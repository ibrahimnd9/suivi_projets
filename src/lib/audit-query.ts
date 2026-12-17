import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { READ_ACTIONS } from "@/lib/audit-labels";

/** Filtres du journal de traçabilité, communs à la page et à son export (SF-13). */
export type AuditFilters = {
  q: string;
  action: string;
  userId: string;
  entity: string;
  entityId: string;
  from: string;
  to: string;
  /** Consultations, téléchargements et exports : masqués par défaut pour garder le journal lisible. */
  reads: boolean;
};

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

export function parseAuditFilters(params: Params): AuditFilters {
  const get = (key: string) => {
    const v = params instanceof URLSearchParams ? params.get(key) : params[key];
    return typeof v === "string" ? v.trim() : "";
  };
  const action = get("action");
  return {
    q: get("q"),
    action,
    userId: get("utilisateur"),
    entity: get("type"),
    entityId: get("objet"),
    from: get("du"),
    to: get("au"),
    // Filtrer explicitement sur une action de lecture, ou sur un objet précis, les affiche d'office.
    reads: get("lectures") === "1" || READ_ACTIONS.includes(action) || !!get("objet"),
  };
}

export function auditWhere(f: AuditFilters): Prisma.AuditLogWhereInput {
  const valid = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
  return {
    ...(f.q && {
      OR: [
        { entity: { contains: f.q, mode: "insensitive" } },
        { entityLabel: { contains: f.q, mode: "insensitive" } },
        { field: { contains: f.q, mode: "insensitive" } },
        { oldValue: { contains: f.q, mode: "insensitive" } },
        { newValue: { contains: f.q, mode: "insensitive" } },
      ],
    }),
    ...(f.action ? { action: f.action } : !f.reads && { action: { notIn: READ_ACTIONS } }),
    ...(f.userId && { userId: f.userId }),
    ...(f.entity && { entity: f.entity }),
    ...(f.entityId && { entityId: f.entityId }),
    ...((valid(f.from) || valid(f.to)) && {
      createdAt: {
        ...(valid(f.from) && { gte: new Date(`${f.from}T00:00:00`) }),
        ...(valid(f.to) && { lte: new Date(`${f.to}T23:59:59.999`) }),
      },
    }),
  };
}

/** Paramètres d'URL reproduisant les filtres (pagination, export). */
export function auditSearchParams(f: AuditFilters) {
  const params = new URLSearchParams();
  if (f.q) params.set("q", f.q);
  if (f.action) params.set("action", f.action);
  if (f.userId) params.set("utilisateur", f.userId);
  if (f.entity) params.set("type", f.entity);
  if (f.entityId) params.set("objet", f.entityId);
  if (f.from) params.set("du", f.from);
  if (f.to) params.set("au", f.to);
  if (f.reads) params.set("lectures", "1");
  return params;
}

/** Résumé lisible des filtres, consigné quand le journal lui-même est exporté. */
export function describeAuditFilters(f: AuditFilters) {
  const parts = [
    f.q && `recherche « ${f.q} »`,
    f.action && `action ${f.action}`,
    f.userId && `utilisateur ${f.userId}`,
    f.entity && `type ${f.entity}`,
    f.entityId && `objet ${f.entityId}`,
    f.from && `du ${f.from}`,
    f.to && `au ${f.to}`,
    f.reads ? "lectures incluses" : "lectures exclues",
  ].filter(Boolean);
  return parts.join(", ");
}
