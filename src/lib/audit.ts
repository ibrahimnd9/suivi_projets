import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { db } from "@/lib/db";
import { requestMeta, displayName } from "@/lib/auth/session";

type Actor = { id: string; firstName: string; lastName: string } | null;

type AuditInput = {
  actor: Actor;
  action: string;
  entity: string;
  entityId?: string | null;
  entityLabel?: string | null;
  field?: string | null;
  oldValue?: unknown;
  newValue?: unknown;
};

function toText(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export async function audit(input: AuditInput) {
  const { ipAddress } = await requestMeta();
  await db.auditLog.create({
    data: {
      userId: input.actor?.id ?? null,
      userName: input.actor ? displayName(input.actor) : null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      entityLabel: input.entityLabel ?? null,
      field: input.field ?? null,
      oldValue: toText(input.oldValue),
      newValue: toText(input.newValue),
      ipAddress,
    },
  });
}

/**
 * Historise champ par champ les différences entre l'état avant et après.
 * `labels` donne le libellé lisible de chaque champ suivi (les autres sont ignorés).
 */
export async function auditChanges<T extends Record<string, unknown>>(
  base: Omit<AuditInput, "action" | "field" | "oldValue" | "newValue">,
  before: T,
  after: Partial<T>,
  labels: Partial<Record<keyof T, string>>,
) {
  const rows = [];
  for (const key of Object.keys(labels) as (keyof T)[]) {
    if (!(key in after)) continue;
    const oldValue = toText(before[key]);
    const newValue = toText(after[key]);
    if (oldValue !== newValue) {
      rows.push({ field: labels[key]!, oldValue, newValue });
    }
  }
  for (const row of rows) await audit({ ...base, action: "UPDATE", ...row });
  return rows.length;
}

/** Durée de conservation légale du journal (SF-13) : rien n'est effacé avant ce délai. */
export const AUDIT_RETENTION_YEARS = 10;

type Person = { id: string; firstName: string; lastName: string };

/**
 * Trace une consultation ou un téléchargement. Une même personne qui revient sur le même objet
 * par le même chemin dans la fenêtre `dedupeMinutes` n'ajoute pas de ligne : le journal reste
 * lisible sans perdre l'information « qui a vu quoi, et quand pour la première fois ».
 */
export async function recordAccess(input: {
  actor: Person;
  action: "VIEW" | "DOWNLOAD" | "EXPORT";
  entity: string;
  entityId?: string | null;
  entityLabel?: string | null;
  detail?: string | null;
  dedupeMinutes?: number;
}) {
  const detail = input.detail ?? null;
  if (input.dedupeMinutes) {
    const since = new Date(new Date().getTime() - input.dedupeMinutes * 60_000);
    const recent = await db.auditLog.findFirst({
      where: {
        userId: input.actor.id,
        action: input.action,
        entity: input.entity,
        entityId: input.entityId ?? null,
        newValue: detail,
        createdAt: { gte: since },
      },
      select: { id: true },
    });
    if (recent) return false;
  }
  await audit({
    actor: input.actor,
    action: input.action,
    entity: input.entity,
    entityId: input.entityId,
    entityLabel: input.entityLabel,
    newValue: detail,
  });
  return true;
}

/**
 * Consultation d'une page (chemin pris dans l'en-tête posé par le proxy).
 * `cache` évite la double écriture quand la mise en page et la page la demandent dans le même rendu.
 */
const recordViewOnce = cache(
  async (actorId: string, firstName: string, lastName: string, entity: string, entityId: string | null, entityLabel: string | null) => {
    const path = (await headers()).get("x-synap-path");
    const actor = { id: actorId, firstName, lastName };
    await recordAccess({ actor, action: "VIEW", entity, entityId, entityLabel, detail: path, dedupeMinutes: 30 });
  },
);

export function recordView(actor: Person, entity: string, entityId: string | null, entityLabel: string | null) {
  return recordViewOnce(actor.id, actor.firstName, actor.lastName, entity, entityId, entityLabel);
}

/**
 * Purge des lignes dont la conservation est échue (une marge d'un jour couvre l'écart d'horloge
 * avec la base, qui refuse toute suppression plus récente). Elle laisse elle-même une trace.
 * Appelée hors requête (moteur de notifications) : pas d'en-têtes, donc pas d'`audit()`.
 */
export async function purgeExpiredAuditLogs(now = new Date()) {
  const cutoff = new Date(now);
  cutoff.setFullYear(cutoff.getFullYear() - AUDIT_RETENTION_YEARS);
  cutoff.setDate(cutoff.getDate() - 1);
  const { count } = await db.auditLog.deleteMany({ where: { createdAt: { lt: cutoff } } });
  if (count > 0) {
    await db.auditLog.create({
      data: {
        action: "PURGE",
        entity: "Journal",
        entityLabel: "Journal de traçabilité",
        field: "Conservation",
        oldValue: `antérieur au ${cutoff.toISOString().slice(0, 10)}`,
        newValue: `${count} ligne(s) supprimée(s)`,
      },
    });
  }
  return count;
}
