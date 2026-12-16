import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { AUDIT_RETENTION_YEARS, recordView } from "@/lib/audit";
import { auditSearchParams, auditWhere, parseAuditFilters, type AuditFilters } from "@/lib/audit-query";
import { Badge, EmptyState, PageHeader, formatDateTime } from "@/components/ui";
import { AUDIT_ACTIONS, auditAction } from "@/lib/audit-labels";

export const metadata: Metadata = { title: "Journal de traçabilité" };

const PAGE_SIZE = 50;

export default async function JournalPage({ searchParams }: PageProps<"/admin/journal">) {
  const user = await requirePermission("admin.audit");
  const sp = await searchParams;
  const filters = parseAuditFilters(sp);
  const page = Math.max(1, Number(typeof sp.page === "string" ? sp.page : "") || 1);
  const where = auditWhere(filters);
  await recordView(user, "Journal", null, "Journal de traçabilité");

  const [logs, total, users, entities, objectLog] = await Promise.all([
    db.auditLog.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    db.auditLog.count({ where }),
    db.user.findMany({ orderBy: [{ lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }),
    db.auditLog.findMany({ distinct: ["entity"], select: { entity: true }, orderBy: { entity: "asc" } }),
    filters.entityId
      ? db.auditLog.findFirst({
          where: { entityId: filters.entityId, entityLabel: { not: null } },
          orderBy: { createdAt: "desc" },
          select: { entity: true, entityLabel: true },
        })
      : null,
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const link = (changes: Partial<AuditFilters>, p?: number) => {
    const params = auditSearchParams({ ...filters, ...changes });
    if (p) params.set("page", String(p));
    return `/admin/journal?${params}`;
  };
  const exportHref = `/api/journal?${auditSearchParams(filters)}`;

  return (
    <>
      <PageHeader
        title="Journal de traçabilité"
        description={`${total} événement${total > 1 ? "s" : ""} · conservation garantie ${AUDIT_RETENTION_YEARS} ans, journal non modifiable`}
        actions={<a href={exportHref} className="btn btn-secondary">Exporter (Excel)</a>}
      />

      {filters.entityId && (
        <div className="card mb-4 flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
          <span>
            Historique de l’objet <strong>{objectLog?.entityLabel ?? filters.entityId}</strong>
            {objectLog && <span className="text-zinc-500"> ({objectLog.entity})</span>}
          </span>
          <Link href={link({ entityId: "" })} className="text-brand-600 hover:underline">Retirer ce filtre</Link>
        </div>
      )}

      <form className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        {filters.entityId && <input type="hidden" name="objet" value={filters.entityId} />}
        <input name="q" defaultValue={filters.q} placeholder="Rechercher (objet, champ, valeur)…" className="input" />
        <select name="action" defaultValue={filters.action} className="input" aria-label="Action">
          <option value="">Toutes les actions</option>
          {Object.entries(AUDIT_ACTIONS).map(([value, a]) => (
            <option key={value} value={value}>{a.label}</option>
          ))}
        </select>
        <select name="type" defaultValue={filters.entity} className="input" aria-label="Type d’objet">
          <option value="">Tous les types d’objet</option>
          {entities.map((e) => (
            <option key={e.entity} value={e.entity}>{e.entity}</option>
          ))}
        </select>
        <select name="utilisateur" defaultValue={filters.userId} className="input" aria-label="Utilisateur">
          <option value="">Tous les utilisateurs</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>{u.lastName.toUpperCase()} {u.firstName}</option>
          ))}
        </select>
        <input type="date" name="du" defaultValue={filters.from} className="input" aria-label="Du" />
        <input type="date" name="au" defaultValue={filters.to} className="input" aria-label="Au" />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="lectures" value="1" defaultChecked={filters.reads} />
          Inclure consultations, téléchargements et exports
        </label>
        <button className="btn btn-secondary">Filtrer</button>
      </form>

      <div className="card overflow-x-auto">
        {logs.length === 0 ? (
          <EmptyState>Aucun événement.</EmptyState>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Utilisateur</th>
                <th>Action</th>
                <th>Objet</th>
                <th>Donnée modifiée</th>
                <th>Ancienne valeur</th>
                <th>Nouvelle valeur</th>
                <th>Adresse IP</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((log) => {
                const a = auditAction(log.action);
                return (
                  <tr key={log.id}>
                    <td className="whitespace-nowrap">{formatDateTime(log.createdAt)}</td>
                    <td className="whitespace-nowrap">{log.userName ?? <span className="text-zinc-400">—</span>}</td>
                    <td><Badge tone={a.tone}>{a.label}</Badge></td>
                    <td className="min-w-56">
                      <span className="text-xs text-zinc-500">{log.entity}</span>
                      {log.entityId && log.entityId !== filters.entityId ? (
                        <p>
                          <Link href={link({ entityId: log.entityId }, 1)} className="hover:underline" title="Voir tout l’historique de cet objet">
                            {log.entityLabel ?? log.entityId}
                          </Link>
                        </p>
                      ) : (
                        <p>{log.entityLabel ?? "—"}</p>
                      )}
                    </td>
                    <td>{log.field ?? "—"}</td>
                    <td className="max-w-48 truncate text-zinc-500" title={log.oldValue ?? ""}>{log.oldValue ?? "—"}</td>
                    <td className="max-w-48 truncate" title={log.newValue ?? ""}>{log.newValue ?? "—"}</td>
                    <td className="whitespace-nowrap text-xs text-zinc-500">{log.ipAddress ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {pages > 1 && (
        <div className="mt-4 flex items-center justify-between text-sm">
          <span className="text-zinc-500">Page {page} / {pages}</span>
          <div className="flex gap-2">
            {page > 1 && <Link href={link({}, page - 1)} className="btn btn-secondary">Précédent</Link>}
            {page < pages && <Link href={link({}, page + 1)} className="btn btn-secondary">Suivant</Link>}
          </div>
        </div>
      )}
    </>
  );
}
