import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { accessExpired } from "@/lib/auth/permissions";
import { ORGANIZATION_KIND_LABELS } from "@/lib/organizations";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { saveOrganization, toggleOrganization } from "./actions";

export const metadata: Metadata = { title: "Organismes partenaires" };

type Values = {
  name: string;
  acronym: string | null;
  kind: string;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  notes: string | null;
};

function OrganizationFields({ values }: { values?: Values }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <label className="label">Nom *</label>
        <input name="name" defaultValue={values?.name} required className="input" />
      </div>
      <div className="grid grid-cols-[8rem_1fr] gap-3">
        <div>
          <label className="label">Sigle</label>
          <input name="acronym" defaultValue={values?.acronym ?? ""} className="input" />
        </div>
        <div>
          <label className="label">Type *</label>
          <select name="kind" defaultValue={values?.kind ?? "PARTENAIRE"} className="input">
            {Object.entries(ORGANIZATION_KIND_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <label className="label">Correspondant</label>
        <input name="contactName" defaultValue={values?.contactName ?? ""} className="input" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="label">Email</label>
          <input name="contactEmail" type="email" defaultValue={values?.contactEmail ?? ""} className="input" />
        </div>
        <div>
          <label className="label">Téléphone</label>
          <input name="contactPhone" defaultValue={values?.contactPhone ?? ""} className="input" />
        </div>
      </div>
      <div className="sm:col-span-2">
        <label className="label">Observations</label>
        <input name="notes" defaultValue={values?.notes ?? ""} className="input" placeholder="Convention, périmètre…" />
      </div>
    </div>
  );
}

export default async function OrganizationsPage() {
  await requirePermission("admin.organisation");
  const organizations = await db.organization.findMany({
    orderBy: { name: "asc" },
    include: { users: { select: { active: true, accessExpiresAt: true } } },
  });
  const now = new Date();

  return (
    <>
      <PageHeader
        title="Organismes partenaires"
        description="Organismes d’appartenance des utilisateurs externes. Désactiver un organisme suspend l’accès de tous ses utilisateurs."
      />

      <details className="card mb-6 p-5">
        <summary className="cursor-pointer list-none font-semibold text-brand-800">+ Ajouter un organisme</summary>
        <div className="mt-4">
          <ActionForm action={saveOrganization.bind(null, null)} submitLabel="Ajouter" resetOnSuccess>
            <OrganizationFields />
          </ActionForm>
        </div>
      </details>

      <section className="card overflow-x-auto">
        {organizations.length === 0 ? (
          <EmptyState>Aucun organisme enregistré.</EmptyState>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Organisme</th>
                <th>Type</th>
                <th>Correspondant</th>
                <th>Comptes externes</th>
                <th>Statut</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {organizations.map((organization) => {
                const valid = organization.users.filter((u) => u.active && !accessExpired(u, now)).length;
                return (
                  <tr key={organization.id}>
                    <td>
                      <span className="font-medium">{organization.name}</span>
                      {organization.acronym && <span className="text-zinc-500"> ({organization.acronym})</span>}
                      {organization.notes && <p className="text-xs text-zinc-500">{organization.notes}</p>}
                    </td>
                    <td>{ORGANIZATION_KIND_LABELS[organization.kind]}</td>
                    <td className="text-sm">
                      {organization.contactName ?? "—"}
                      {organization.contactEmail && <p className="text-xs text-zinc-500">{organization.contactEmail}</p>}
                    </td>
                    <td>
                      <Link
                        href={`/admin/utilisateurs?organisme=${organization.id}`}
                        className="text-brand-700 hover:underline"
                      >
                        {valid} actif(s)
                      </Link>
                      {organization.users.length > valid && (
                        <p className="text-xs text-zinc-500">{organization.users.length - valid} échu(s) ou désactivé(s)</p>
                      )}
                    </td>
                    <td>
                      {organization.active ? <Badge tone="green">Actif</Badge> : <Badge tone="red">Désactivé</Badge>}
                    </td>
                    <td className="relative text-right">
                      <div className="flex justify-end gap-2">
                        <details className="inline-block">
                          <summary className="btn btn-secondary cursor-pointer list-none px-2 py-1 text-xs">Modifier</summary>
                          <div className="absolute right-0 z-10 mt-2 w-[min(40rem,85vw)] rounded-xl border border-zinc-200 bg-white p-4 text-left shadow-lg">
                            <ActionForm action={saveOrganization.bind(null, organization.id)}>
                              <OrganizationFields values={organization} />
                            </ActionForm>
                          </div>
                        </details>
                        <form action={toggleOrganization.bind(null, organization.id)}>
                          <SubmitButton
                            className="btn btn-secondary px-2 py-1 text-xs"
                            pendingLabel="…"
                            confirm={
                              organization.active
                                ? `Désactiver « ${organization.name} » ? L’accès de ses utilisateurs externes sera suspendu.`
                                : undefined
                            }
                          >
                            {organization.active ? "Désactiver" : "Réactiver"}
                          </SubmitButton>
                        </form>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
