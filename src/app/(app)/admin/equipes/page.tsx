import type { Metadata } from "next";
import type { ReactNode } from "react";
import { db } from "@/lib/db";
import { displayName, requirePermission } from "@/lib/auth/session";
import { TEAM_KIND_LABELS, isUsableMember } from "@/lib/teams";
import { ActionForm } from "@/components/action-form";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { saveTeam, toggleTeam } from "./actions";

export const metadata: Metadata = { title: "Équipes et comités" };

type Person = { id: string; label: string; external: boolean };
type Values = { name: string; kind: string; description: string | null; leaderId: string | null; memberIds: string[] };

function TeamFields({ values, people }: { values?: Values; people: Person[] }) {
  const internals = people.filter((p) => !p.external);
  const externals = people.filter((p) => p.external);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div>
        <label className="label">Nom *</label>
        <input name="name" defaultValue={values?.name} required className="input" />
      </div>
      <div>
        <label className="label">Nature *</label>
        <select name="kind" defaultValue={values?.kind ?? "EQUIPE"} className="input">
          {Object.entries(TEAM_KIND_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        <p className="mt-1 text-xs text-zinc-500">Un comité peut valider des diligences ; il ne compte pas d’externe.</p>
      </div>
      <div>
        <label className="label">Animateur / président</label>
        <select name="leaderId" defaultValue={values?.leaderId ?? ""} className="input">
          <option value="">—</option>
          {internals.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label">Mission</label>
        <input name="description" defaultValue={values?.description ?? ""} className="input" />
      </div>
      <div className="sm:col-span-2">
        <label className="label">Membres</label>
        <select name="memberIds" multiple defaultValue={values?.memberIds ?? []} className="input h-44">
          <optgroup label="Internes">
            {internals.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </optgroup>
          {externals.length > 0 && (
            <optgroup label="Externes (équipes uniquement)">
              {externals.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </optgroup>
          )}
        </select>
        <p className="mt-1 text-xs text-zinc-500">Ctrl ou ⌘ + clic pour choisir plusieurs personnes. L’animateur est ajouté d’office.</p>
      </div>
    </div>
  );
}

export default async function TeamsPage() {
  await requirePermission("admin.organisation");
  const [teams, users] = await Promise.all([
    db.team.findMany({
      orderBy: [{ kind: "asc" }, { name: "asc" }],
      include: {
        leader: true,
        members: { include: { user: { include: { organization: { select: { active: true, name: true } } } } } },
        _count: { select: { diligencesToValidate: true } },
      },
    }),
    db.user.findMany({
      where: { active: true },
      orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
      include: { organization: { select: { active: true, name: true } } },
    }),
  ]);
  const people: Person[] = users
    .filter((u) => isUsableMember(u))
    .map((u) => ({
      id: u.id,
      external: u.profile === "EXTERNE",
      label: u.profile === "EXTERNE" ? `${displayName(u)} (${u.organization?.name ?? "externe"})` : displayName(u),
    }));
  // Un membre devenu inutilisable reste sélectionné dans le formulaire de son équipe
  const withCurrent = (members: { userId: string; user: (typeof users)[number] }[]) => {
    const known = new Set(people.map((p) => p.id));
    const extra = members
      .filter((m) => !known.has(m.userId))
      .map((m) => ({ id: m.userId, external: m.user.profile === "EXTERNE", label: `${displayName(m.user)} (inactif)` }));
    return [...people, ...extra];
  };

  return (
    <>
      <PageHeader
        title="Équipes et comités"
        description="Groupes réutilisables : une équipe se voit confier une diligence ou rejoint un projet en une fois ; un comité valide collégialement."
      />

      <details className="card mb-6 p-5">
        <summary className="cursor-pointer list-none font-semibold text-brand-800">+ Ajouter une équipe ou un comité</summary>
        <div className="mt-4">
          <ActionForm action={saveTeam.bind(null, null)} submitLabel="Ajouter" resetOnSuccess>
            <TeamFields people={people} />
          </ActionForm>
        </div>
      </details>

      <section className="card overflow-x-auto">
        {teams.length === 0 ? (
          <EmptyState>Aucune équipe ni aucun comité.</EmptyState>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Nom</th>
                <th>Nature</th>
                <th>Animateur / président</th>
                <th>Membres</th>
                <th>Statut</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {teams.map((team) => (
                <tr key={team.id} data-id={team.id}>
                  <td>
                    <span className="font-medium">{team.name}</span>
                    {team.description && <p className="text-xs text-zinc-500">{team.description}</p>}
                  </td>
                  <td>
                    <Badge tone={team.kind === "COMITE" ? "brand" : "zinc"}>{TEAM_KIND_LABELS[team.kind]}</Badge>
                    {team.kind === "COMITE" && team._count.diligencesToValidate > 0 && (
                      <p className="text-xs text-zinc-500">Valide {team._count.diligencesToValidate} diligence(s)</p>
                    )}
                  </td>
                  <td className="text-sm">{team.leader ? displayName(team.leader) : "—"}</td>
                  <td className="text-sm">
                    {team.members.length === 0
                      ? "—"
                      : team.members
                          .map((m) => ({ m, name: displayName(m.user) }))
                          .sort((a, b) => a.name.localeCompare(b.name, "fr"))
                          .map(({ m, name }) => (
                            <span key={m.id} className={isUsableMember(m.user) ? "" : "text-zinc-400 line-through"}>
                              {name}
                              {m.user.profile === "EXTERNE" && <span className="text-xs text-zinc-500"> ({m.user.organization?.name})</span>}
                            </span>
                          ))
                          .reduce<ReactNode[]>((acc, node, i) => (i ? [...acc, ", ", node] : [node]), [])}
                  </td>
                  <td>{team.active ? <Badge tone="green">Active</Badge> : <Badge tone="red">Désactivée</Badge>}</td>
                  <td className="relative text-right">
                    <div className="flex items-start justify-end gap-2">
                      <details className="inline-block">
                        <summary className="btn btn-secondary cursor-pointer list-none px-2 py-1 text-xs">Modifier</summary>
                        <div className="absolute right-0 z-10 mt-2 w-[min(40rem,85vw)] rounded-xl border border-zinc-200 bg-white p-4 text-left shadow-lg">
                          <ActionForm action={saveTeam.bind(null, team.id)}>
                            <TeamFields
                              people={withCurrent(team.members)}
                              values={{ ...team, memberIds: team.members.map((m) => m.userId) }}
                            />
                          </ActionForm>
                        </div>
                      </details>
                      <ActionForm action={toggleTeam.bind(null, team.id)} submitLabel={team.active ? "Désactiver" : "Réactiver"} className="text-left text-xs">
                        <span />
                      </ActionForm>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
