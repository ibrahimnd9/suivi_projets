import type { Metadata } from "next";
import Link from "next/link";
import { displayName, requirePermission } from "@/lib/auth/session";
import { PROFILE_LABELS } from "@/lib/auth/permissions";
import { recordView } from "@/lib/audit";
import { accessReview, type ReviewUser } from "@/lib/governance";
import { Badge, EmptyState, PageHeader, formatDate, formatDateTime } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { deactivateUsers } from "./actions";

export const metadata: Metadata = { title: "Revue des accès" };

function who(u: ReviewUser) {
  return (
    <>
      <Link href={`/admin/utilisateurs/${u.id}`} className="font-semibold text-brand-700 hover:underline">
        {displayName(u)}
      </Link>
      <p className="text-xs text-zinc-500">
        {PROFILE_LABELS[u.profile]} · {u.organization?.name ?? u.direction?.code ?? "—"}
      </p>
    </>
  );
}

function ReviewTable({ users, detail, selectable }: { users: ReviewUser[]; detail: (u: ReviewUser) => string; selectable?: boolean }) {
  if (users.length === 0) return <EmptyState>Aucun compte.</EmptyState>;
  return (
    <table className="data-table">
      <tbody>
        {users.map((u) => (
          <tr key={u.id}>
            {selectable && (
              <td className="w-8">
                <input type="checkbox" name="userId" value={u.id} aria-label={`Désactiver ${displayName(u)}`} />
              </td>
            )}
            <td>{who(u)}</td>
            <td className="text-sm text-zinc-600">{detail(u)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const lastLogin = (u: ReviewUser) => (u.lastLoginAt ? `Dernière connexion le ${formatDate(u.lastLoginAt)}` : `Jamais connecté (créé le ${formatDate(u.createdAt)})`);

export default async function AccessReviewPage({ searchParams }: PageProps<"/admin/acces">) {
  const user = await requirePermission("admin.users");
  const sp = await searchParams;
  const requested = Number(typeof sp.jours === "string" ? sp.jours : "");
  const inactiveDays = [30, 60, 90, 180, 365].includes(requested) ? requested : 90;
  const review = await accessReview({ inactiveDays });
  await recordView(user, "Revue des accès", null, "Revue des accès");
  const toReview = review.inactive.length + review.expired.length;

  return (
    <>
      <PageHeader
        title="Revue des accès"
        description="À mener périodiquement : comptes dormants, accès externes échus ou proches de leur fin, comptes sans N+1, comptes verrouillés, comptes à privilèges."
        actions={<a href={`/api/export/acces?jours=${inactiveDays}`} className="btn btn-secondary">Exporter (Excel)</a>}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Sans connexion", review.inactive.length],
          ["Externes échus encore actifs", review.expired.length],
          [`Fin d’accès sous ${review.expiringDays} j`, review.expiring.length],
          ["Sans N+1", review.noManager.length],
          ["Verrouillés", review.locked.length],
          ["Administrateurs", review.admins.length],
        ].map(([label, value]) => (
          <div key={label} className="card p-4">
            <p className="text-xs text-zinc-500">{label}</p>
            <p className="text-2xl font-semibold text-brand-800">{value}</p>
          </div>
        ))}
      </div>

      <section className="card mb-6 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-brand-800">Comptes à désactiver ({toReview})</h2>
          <form className="flex items-center gap-2 text-sm">
            <label htmlFor="jours">Sans connexion depuis</label>
            <select id="jours" name="jours" defaultValue={inactiveDays} className="input w-auto">
              {[30, 60, 90, 180, 365].map((d) => (
                <option key={d} value={d}>{d} jours</option>
              ))}
            </select>
            <button className="btn btn-secondary">Appliquer</button>
          </form>
        </div>
        {toReview === 0 ? (
          <EmptyState>Aucun compte dormant ni accès échu.</EmptyState>
        ) : (
          <ActionForm action={deactivateUsers} submitLabel="Désactiver les comptes cochés">
            <h3 className="text-sm font-medium">Sans connexion depuis {review.inactiveDays} jours</h3>
            <ReviewTable users={review.inactive} detail={lastLogin} selectable />
            <h3 className="text-sm font-medium">Comptes externes dont l’accès est échu</h3>
            <ReviewTable users={review.expired} detail={(u) => `Accès échu le ${formatDate(u.accessExpiresAt)}`} selectable />
            <div>
              <label className="label">Motif (repris dans le journal)</label>
              <input name="reason" maxLength={200} placeholder="Revue des accès du trimestre" className="input" />
            </div>
          </ActionForm>
        )}
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-3 font-semibold text-brand-800">Fin d’accès dans les {review.expiringDays} jours</h2>
          <ReviewTable users={review.expiring} detail={(u) => `Accès jusqu’au ${formatDate(u.accessExpiresAt)}`} />
        </section>
        <section className="card p-5">
          <h2 className="mb-3 font-semibold text-brand-800">Comptes sans N+1</h2>
          <p className="mb-2 text-xs text-zinc-500">Leurs fiches de temps ne peuvent pas être validées et leurs retards ne sont pas escaladés.</p>
          <ReviewTable users={review.noManager} detail={lastLogin} />
        </section>
        <section className="card p-5">
          <h2 className="mb-3 font-semibold text-brand-800">Comptes verrouillés</h2>
          <ReviewTable users={review.locked} detail={(u) => `Verrouillé jusqu’au ${formatDateTime(u.lockedUntil)}`} />
        </section>
        <section className="card p-5">
          <h2 className="mb-3 font-semibold text-brand-800">Comptes administrateurs</h2>
          <p className="mb-2 text-xs text-zinc-500">À limiter au strict nécessaire.</p>
          <ReviewTable users={review.admins} detail={lastLogin} />
          {review.admins.length > 3 && <Badge tone="amber">Plus de trois administrateurs actifs</Badge>}
        </section>
      </div>
    </>
  );
}
