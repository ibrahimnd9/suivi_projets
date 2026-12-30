import Link from "next/link";
import { db } from "@/lib/db";
import { requirePermission, displayName } from "@/lib/auth/session";
import { inactiveHoldings } from "@/lib/ptba-execution";
import { ActionForm } from "@/components/action-form";
import { EmptyState, PageHeader } from "@/components/ui";
import { reassignHoldings } from "./actions";

export const metadata = { title: "Réaffectation PTBA" };

/** Réaffectation des engagements PTBA des comptes désactivés (RG-16, REC-10). */
export default async function PtbaReassignPage() {
  await requirePermission("ptba.manage");
  const [holdings, people] = await Promise.all([
    inactiveHoldings(),
    db.user.findMany({
      where: { active: true, profile: { not: "EXTERNE" } },
      orderBy: [{ lastName: "asc" }],
      select: { id: true, firstName: true, lastName: true },
    }),
  ]);

  return (
    <>
      <PageHeader
        title="Réaffectation des activités PTBA"
        description="Désactiver un compte ne supprime ni ses contributions ni l’historique : ses engagements en cours attendent ici une réaffectation."
        actions={<Link href="/ptba" className="btn btn-secondary">Retour au PTBA</Link>}
      />
      {holdings.length === 0 ? (
        <div className="card"><EmptyState>Aucun compte désactivé ne tient de rôle, de livrable ou de préalable en cours.</EmptyState></div>
      ) : (
        <div className="space-y-4">
          {holdings.map((h) => (
            <section key={h.user.id} className="card p-6">
              <h2 className="font-semibold text-brand-800">{displayName(h.user)}</h2>
              <p className="mb-3 text-sm text-zinc-600">
                {h.roles} rôle(s) sur {h.activities} activité(s) · {h.deliverables} livrable(s) non validé(s) · {h.prerequisites} préalable(s) non levé(s)
              </p>
              <ActionForm action={reassignHoldings.bind(null, h.user.id)} submitLabel="Réaffecter" className="grid gap-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
                <div>
                  <label className="label">Réaffecter à *</label>
                  <select name="toUserId" required defaultValue="" className="input">
                    <option value="" disabled>Choisir…</option>
                    {people.map((p) => <option key={p.id} value={p.id}>{p.lastName.toUpperCase()} {p.firstName}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label">Date d’effet</label>
                  <input type="date" name="startDate" className="input" />
                </div>
              </ActionForm>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
