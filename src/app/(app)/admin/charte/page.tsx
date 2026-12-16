import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { displayName, requirePermission } from "@/lib/auth/session";
import { PROFILE_LABELS } from "@/lib/auth/permissions";
import { Badge, EmptyState, PageHeader, formatDate } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { publishCharter } from "./actions";

export const metadata: Metadata = { title: "Charte d’utilisation" };

export default async function AdminCharterPage() {
  await requirePermission("admin.users");
  const [charters, activeUsers] = await Promise.all([
    db.charter.findMany({
      orderBy: { version: "desc" },
      include: { publishedBy: true, _count: { select: { acceptances: true } } },
    }),
    db.user.findMany({
      where: { active: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true, profile: true, lastLoginAt: true },
    }),
  ]);
  const current = charters[0] ?? null;
  const acceptedIds = current
    ? new Set(
        (await db.charterAcceptance.findMany({ where: { charterId: current.id }, select: { userId: true } })).map(
          (a) => a.userId,
        ),
      )
    : new Set<string>();
  const pending = activeUsers.filter((u) => !acceptedIds.has(u.id));
  const acceptedActive = activeUsers.length - pending.length;

  return (
    <>
      <PageHeader
        title="Charte d’utilisation"
        description="Chaque utilisateur, interne ou externe, accepte la dernière version publiée avant d’accéder à la plateforme. Une version publiée ne se modifie plus : publier une nouvelle version demande une nouvelle acceptation."
        actions={current ? <Link href="/charte" className="btn btn-secondary">Voir la charte en vigueur</Link> : undefined}
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-1 font-semibold text-brand-800">
            {current ? `Publier la version ${current.version + 1}` : "Publier la première version"}
          </h2>
          <p className="mb-4 text-xs text-zinc-500">
            {current
              ? "Le texte de la version en vigueur est repris : modifiez-le puis publiez."
              : "Tant qu’aucune charte n’est publiée, aucune acceptation n’est demandée."}
          </p>
          <ActionForm action={publishCharter} submitLabel="Publier cette version">
            <div>
              <label className="label">Titre *</label>
              <input name="title" defaultValue={current?.title ?? "Charte d’utilisation de SYNAP-SUIVI"} className="input" />
            </div>
            <div>
              <label className="label">Texte *</label>
              <textarea name="content" rows={14} defaultValue={current?.content ?? ""} className="input font-mono text-xs" />
            </div>
          </ActionForm>
        </section>

        <section className="card p-5">
          <h2 className="mb-3 font-semibold text-brand-800">Acceptations de la version en vigueur</h2>
          {!current ? (
            <EmptyState>Aucune charte publiée.</EmptyState>
          ) : (
            <>
              <p className="mb-3 text-sm">
                <strong>{acceptedActive}</strong> compte{acceptedActive > 1 ? "s" : ""} actif{acceptedActive > 1 ? "s" : ""} sur{" "}
                {activeUsers.length} ont accepté la version {current.version}.
              </p>
              {pending.length === 0 ? (
                <Badge tone="green">Tous les comptes actifs ont accepté</Badge>
              ) : (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>En attente d’acceptation</th>
                      <th>Profil</th>
                      <th>Dernière connexion</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pending.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <Link href={`/admin/utilisateurs/${u.id}`} className="hover:underline">{displayName(u)}</Link>
                        </td>
                        <td>{PROFILE_LABELS[u.profile]}</td>
                        <td>{u.lastLoginAt ? formatDate(u.lastLoginAt) : "Jamais"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </>
          )}
        </section>
      </div>

      {charters.length > 0 && (
        <section className="card mt-6 p-5">
          <h2 className="mb-3 font-semibold text-brand-800">Versions publiées</h2>
          <table className="data-table">
            <thead>
              <tr>
                <th>Version</th>
                <th>Titre</th>
                <th>Publiée le</th>
                <th>Par</th>
                <th>Acceptations</th>
              </tr>
            </thead>
            <tbody>
              {charters.map((c) => (
                <tr key={c.id}>
                  <td>
                    {c.version} {c.id === current?.id && <Badge tone="green">En vigueur</Badge>}
                  </td>
                  <td>{c.title}</td>
                  <td>{formatDate(c.publishedAt)}</td>
                  <td>{c.publishedBy ? displayName(c.publishedBy) : "—"}</td>
                  <td>{c._count.acceptances}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
