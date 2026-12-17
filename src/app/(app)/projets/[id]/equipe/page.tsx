import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser, displayName } from "@/lib/auth/session";
import { canEditProject, PROJECT_ROLE_LABELS } from "@/lib/auth/permissions";
import { getVisibleProject } from "@/lib/projects";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Badge, EmptyState, formatDate } from "@/components/ui";
import { addTeamToProject, removeMember, saveMember } from "@/app/(app)/projets/actions";
import { TEAM_KIND_LABELS, activeTeams } from "@/lib/teams";
import { ProjectRole } from "@/generated/prisma/enums";

export default async function ProjectTeamPage({ params }: PageProps<"/projets/[id]/equipe">) {
  const user = await requireUser();
  const { id } = await params;
  const project = await getVisibleProject(id, user);
  if (!project) notFound();
  const editable = canEditProject(user, project);

  const today = new Date(new Date().toISOString().slice(0, 10));
  const people = editable
    ? await db.user.findMany({
        // Externes invitables : compte actif, accès non échu, organisme actif (SF-02).
        where: {
          active: true,
          OR: [
            { profile: { not: "EXTERNE" } },
            { profile: "EXTERNE", accessExpiresAt: { gte: today }, organization: { active: true } },
          ],
        },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
        select: { id: true, firstName: true, lastName: true, jobTitle: true, profile: true, organization: true },
      })
    : [];
  const teams = editable ? await activeTeams() : [];
  const internals = people.filter((p) => p.profile !== "EXTERNE");
  const externals = people.filter((p) => p.profile === "EXTERNE");

  const totalPlanned = project.members.reduce((sum, m) => sum + Number(m.plannedHours ?? 0), 0);

  return (
    <div className="space-y-6">
      {editable && (
        <section className="card p-5">
          <h2 className="mb-3 font-semibold text-brand-800">Affecter un intervenant</h2>
          <ActionForm action={saveMember.bind(null, project.id)} submitLabel="Affecter" resetOnSuccess>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <label className="label">Personne</label>
                <select name="userId" required className="input">
                  <option value="">Choisir…</option>
                  <optgroup label="Personnel interne">
                    {internals.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.lastName.toUpperCase()} {p.firstName}
                        {p.jobTitle ? ` — ${p.jobTitle}` : ""}
                      </option>
                    ))}
                  </optgroup>
                  {externals.length > 0 && (
                    <optgroup label="Externes (partenaires)">
                      {externals.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.lastName.toUpperCase()} {p.firstName} — {p.organization?.acronym ?? p.organization?.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </div>
              <div>
                <label className="label">Rôle sur le projet</label>
                <select name="role" defaultValue={ProjectRole.MEMBRE} className="input">
                  {Object.entries(PROJECT_ROLE_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>{label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label">Charge prévue (heures)</label>
                <input name="plannedHours" type="number" min="0" step="0.5" className="input" />
              </div>
            </div>
          </ActionForm>
          <p className="mt-3 text-xs text-zinc-500">
            Affecter une personne déjà présente met à jour son rôle et sa charge prévue. Un externe est invité comme
            membre ou observateur : il n’accède qu’aux diligences et aux pièces qui lui sont confiées.
          </p>
        </section>      )}

      {editable && teams.length > 0 && (
        <section className="card p-5">
          <h2 className="mb-3 font-semibold text-brand-800">Ajouter une équipe ou un comité</h2>
          <ActionForm action={addTeamToProject.bind(null, project.id)} submitLabel="Ajouter ses membres" className="flex flex-wrap items-end gap-3">
            <div className="min-w-64">
              <label className="label">Équipe ou comité</label>
              <select name="teamId" required className="input">
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {TEAM_KIND_LABELS[t.kind]} {t.name} ({t.members.length} membre{t.members.length > 1 ? "s" : ""})
                  </option>
                ))}
              </select>
            </div>
          </ActionForm>
          <p className="mt-3 text-xs text-zinc-500">
            Les membres absents du projet sont affectés comme « Membre » ; les personnes déjà présentes gardent leur rôle.
          </p>
        </section>
      )}

      <section className="card overflow-x-auto">
        {project.members.length === 0 ? (
          <EmptyState>Aucun intervenant n’est affecté à ce projet.</EmptyState>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Intervenant</th>
                <th>Direction / organisme</th>
                <th>Rôle sur le projet</th>
                <th>Charge prévue</th>
                {editable && <th />}
              </tr>
            </thead>
            <tbody>
              {project.members.map((m) => {
                const locked = m.userId === project.leadId || m.userId === project.ownerId;
                return (
                  <tr key={m.id}>
                    <td>
                      <span className="font-medium">{displayName(m.user)}</span>
                      {m.user.jobTitle && <p className="text-xs text-zinc-500">{m.user.jobTitle}</p>}
                    </td>
                    <td>
                      {m.user.profile === "EXTERNE" ? (
                        <>
                          <Badge tone="amber">Externe</Badge> {m.user.organization?.name ?? "—"}
                          <p className="text-xs text-zinc-500">Accès jusqu’au {formatDate(m.user.accessExpiresAt)}</p>
                        </>
                      ) : (
                        (m.user.direction?.name ?? "—")
                      )}
                    </td>
                    <td>{PROJECT_ROLE_LABELS[m.role]}</td>
                    <td>{m.plannedHours ? `${Number(m.plannedHours)} h` : "—"}</td>
                    {editable && (
                      <td className="text-right">
                        {locked ? (
                          <span className="text-xs text-zinc-400">Rôle défini dans la fiche projet</span>
                        ) : (
                          <form action={removeMember.bind(null, project.id, m.id)}>
                            <SubmitButton
                              className="btn btn-danger px-2 py-1 text-xs"
                              pendingLabel="…"
                              confirm={`Retirer ${displayName(m.user)} de l’équipe ?`}
                            >
                              Retirer
                            </SubmitButton>
                          </form>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {totalPlanned > 0 && (
        <p className="text-sm text-zinc-500">
          Charge prévue totale : <span className="font-semibold text-zinc-700">{totalPlanned} h</span>. Elle sera
          comparée au temps réellement consommé à l’étape « Fiches de temps ».
        </p>
      )}
    </div>
  );
}
