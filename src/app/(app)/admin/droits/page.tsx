import type { Metadata } from "next";
import { Check, Minus } from "lucide-react";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { recordView } from "@/lib/audit";
import { PageHeader } from "@/components/ui";
import { PROFILES, PROFILE_LABELS, PROJECT_RULES, permissionRows } from "@/lib/governance";
import { redirect } from "next/navigation";

const EXPORT_HREF = "/api/export/droits";

export const metadata: Metadata = { title: "Matrice des droits" };

export default async function RightsPage() {
  const user = await requireUser();
  if (!can(user.profile, "admin.audit") && !can(user.profile, "admin.users")) redirect("/?refus=1");
  await recordView(user, "Matrice des droits", null, "Matrice des droits");
  const counts = await db.user.groupBy({ by: ["profile"], where: { active: true }, _count: { _all: true } });
  const countOf = (p: string) => counts.find((c) => c.profile === p)?._count._all ?? 0;
  const rows = permissionRows();

  return (
    <>
      <PageHeader
        title="Matrice des droits"
        description="Droits tels qu’ils sont appliqués par la plateforme. Cette matrice est en lecture seule : toute évolution passe par une demande de changement."
        actions={<a href={EXPORT_HREF} className="btn btn-secondary">Exporter (Excel)</a>}
      />
      <section className="card mb-6 overflow-x-auto">
        <h2 className="px-5 pt-5 font-semibold text-brand-800">Droits transversaux par profil</h2>
        <table className="data-table">
          <thead>
            <tr>
              <th>Droit</th>
              {PROFILES.map((p) => (
                <th key={p} className="text-center">
                  {PROFILE_LABELS[p]}
                  <p className="text-xs font-normal text-zinc-500">{countOf(p)} compte{countOf(p) > 1 ? "s" : ""} actif{countOf(p) > 1 ? "s" : ""}</p>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.permission}>
                <td>{row.label}</td>
                {PROFILES.map((p) => (
                  <td key={p} className="text-center">
                    {row.profiles[p] ? (
                      <Check className="mx-auto size-4 text-green-600" aria-label="Oui" />
                    ) : (
                      <Minus className="mx-auto size-4 text-zinc-300" aria-label="Non" />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card overflow-x-auto">
        <h2 className="px-5 pt-5 font-semibold text-brand-800">Droits sur les projets</h2>
        <p className="px-5 text-xs text-zinc-500">Ils dépendent du rôle tenu sur le projet, en plus du profil.</p>
        <table className="data-table">
          <tbody>
            {PROJECT_RULES.map((r) => (
              <tr key={r.subject}>
                <td className="font-medium whitespace-nowrap">{r.subject}</td>
                <td>{r.rule}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </>
  );
}
