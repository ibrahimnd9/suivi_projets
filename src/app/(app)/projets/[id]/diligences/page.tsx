import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { COMMITTEE_PREFIX, activeTeams, committeeLabel, validatorChoiceValue } from "@/lib/teams";
import { requireUser, displayName } from "@/lib/auth/session";
import { canEditProject, isExternal } from "@/lib/auth/permissions";
import { involvedDiligenceWhere } from "@/lib/external";
import { getVisibleProject } from "@/lib/projects";
import { isLate } from "@/lib/diligences";
import { Badge, EmptyState, ProgressBar, RefBadge, formatDate } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { deleteDiligence, saveDiligence } from "@/app/(app)/projets/monitoring-actions";

const asInputDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

function DiligenceFields({
  values,
  statuses,
  priorities,
  people,
  validators,
  committees,
  meetings,
}: {
  values?: {
    title: string;
    origin: string | null;
    description: string | null;
    ownerId: string | null;
    validatorId: string | null;
    validatorTeamId: string | null;
    issuedAt: Date | null;
    dueDate: Date | null;
    statusId: string;
    priorityId: string | null;
    comment: string | null;
    proofUrl: string | null;
    meetingId: string | null;
  };
  statuses: { id: string; label: string }[];
  priorities: { id: string; label: string }[];
  people: { id: string; label: string }[];
  validators: { id: string; label: string }[];
  committees: { id: string; label: string }[];
  meetings: { id: string; label: string }[];
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label">Action *</label>
        <input name="title" defaultValue={values?.title} required className="input" />
      </div>
      <div>
        <label className="label">Origine</label>
        <input name="origin" defaultValue={values?.origin ?? ""} placeholder="COPIL du 12/09, audit…" className="input" />
      </div>
      <div>
        <label className="label">Responsable principal</label>
        <select name="ownerId" defaultValue={values?.ownerId ?? ""} className="input">
          <option value="">—</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label">Validateur</label>
        <select name="validatorId" defaultValue={values ? validatorChoiceValue(values) : ""} className="input">
          <option value="">— Aucun validateur distinct</option>
          <optgroup label="Personnes">
            {validators.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </optgroup>
          {committees.length > 0 && (
            <optgroup label="Comités (validation collégiale)">
              {committees.map((c) => (
                <option key={c.id} value={`${COMMITTEE_PREFIX}${c.id}`}>{c.label}</option>
              ))}
            </optgroup>
          )}
        </select>
        <p className="mt-1 text-xs text-zinc-500">
          Obligatoire lorsque le responsable est un utilisateur sans qualité pour finaliser seul.
        </p>
      </div>
      <div>
        <label className="label">Date d’émission</label>
        <input name="issuedAt" type="date" defaultValue={asInputDate(values?.issuedAt ?? null)} className="input" />
      </div>
      <div>
        <label className="label">Date d’échéance</label>
        <input name="dueDate" type="date" defaultValue={asInputDate(values?.dueDate ?? null)} className="input" />
      </div>
      {values && (
        <div>
          <label className="label">Statut</label>
          <p className="input bg-zinc-50 text-zinc-600">{statuses.find((s) => s.id === values.statusId)?.label ?? "—"}</p>
          <p className="mt-1 text-xs text-zinc-500">Il évolue par le circuit de validation, depuis la fiche de la diligence.</p>
        </div>
      )}
      <div>
        <label className="label">Priorité</label>
        <select name="priorityId" defaultValue={values?.priorityId ?? ""} className="input">
          <option value="">—</option>
          {priorities.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </select>
      </div>
      <div className="sm:col-span-2">
        <label className="label">Description</label>
        <input name="description" defaultValue={values?.description ?? ""} className="input" />
      </div>
      <div>
        <label className="label">Commentaire</label>
        <input name="comment" defaultValue={values?.comment ?? ""} className="input" />
      </div>
      <div>
        <label className="label">Réunion d’origine</label>
        <select name="meetingId" defaultValue={values?.meetingId ?? ""} className="input">
          <option value="">—</option>
          {meetings.map((m) => (
            <option key={m.id} value={m.id}>{m.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label">Preuve (lien)</label>
        <input name="proofUrl" defaultValue={values?.proofUrl ?? ""} placeholder="https://…" className="input" />
      </div>
    </div>
  );
}

export default async function ProjectDiligencesPage({ params }: PageProps<"/projets/[id]/diligences">) {
  const user = await requireUser({ allowExternal: true });
  const { id } = await params;
  const project = await getVisibleProject(id, user);
  if (!project) notFound();
  const editable = canEditProject(user, project);
  // Un externe ne voit que les diligences où il intervient (SF-02).
  const external = isExternal(user);

  const [diligences, statuses, priorities, meetings] = await Promise.all([
    db.diligence.findMany({
      where: { projectId: id, ...(external ? involvedDiligenceWhere(user.id) : {}) },
      include: { owner: true, validator: true, status: true, priority: true, meeting: true, contributions: true },
      orderBy: [{ dueDate: "asc" }, { createdAt: "desc" }],
    }),
    db.refItem.findMany({ where: { kind: "DILIGENCE_STATUS" }, orderBy: { sortOrder: "asc" } }),
    db.refItem.findMany({ where: { kind: "PRIORITY", active: true }, orderBy: { sortOrder: "asc" } }),
    external ? [] : db.meeting.findMany({ where: { projectId: id }, orderBy: { date: "desc" } }),
  ]);

  const now = new Date();
  const people = project.members.map((m) => ({
    id: m.userId,
    label: m.user.profile === "EXTERNE" ? `${displayName(m.user)} (externe)` : displayName(m.user),
  }));
  // La validation reste une responsabilité interne : un externe n'est jamais validateur.
  const validators = project.members
    .filter((m) => m.user.profile !== "EXTERNE")
    .map((m) => ({ id: m.userId, label: displayName(m.user) }));
  const committees = external ? [] : (await activeTeams("COMITE")).map((t) => ({ id: t.id, label: committeeLabel(t.name) }));
  const meetingOptions = meetings.map((m) => ({ id: m.id, label: `${formatDate(m.date)} — ${m.subject}` }));
  const statusOptions = statuses.map((s) => ({ id: s.id, label: s.label }));
  const priorityOptions = priorities.map((p) => ({ id: p.id, label: p.label }));

  const isDone = (d: (typeof diligences)[number]) => (d.status.meta as { done?: boolean } | null)?.done === true;
  const late = diligences.filter((d) => isLate(d, now));

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-4">
        {[
          ["Diligences", diligences.length, "text-brand-700"],
          ["Ouvertes", diligences.filter((d) => !isDone(d)).length, "text-brand-700"],
          ["En retard", late.length, late.length ? "text-red-600" : "text-brand-700"],
          ["Réalisées", diligences.filter(isDone).length, "text-emerald-600"],
        ].map(([label, value, tone]) => (
          <div key={label as string} className="card p-4">
            <p className="text-sm text-zinc-500">{label}</p>
            <p className={`mt-1 text-2xl font-bold ${tone}`}>{value}</p>
          </div>
        ))}
      </div>

      {editable && (
        <details className="card p-5">
          <summary className="cursor-pointer list-none font-semibold text-brand-800">+ Ajouter une diligence</summary>
          <div className="mt-4">
            <ActionForm action={saveDiligence.bind(null, project.id, null)} submitLabel="Ajouter" resetOnSuccess>
              <DiligenceFields statuses={statusOptions} priorities={priorityOptions} people={people} validators={validators} committees={committees} meetings={meetingOptions} />
            </ActionForm>
          </div>
        </details>
      )}

      <section className="card overflow-x-auto">
        {diligences.length === 0 ? (
          <EmptyState>Aucune diligence enregistrée pour ce projet.</EmptyState>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>Action</th>
                <th>Origine</th>
                <th>Responsable principal</th>
                <th>Avancement</th>
                <th>Échéance</th>
                <th>Statut</th>
                <th>Priorité</th>
                {editable && <th />}
              </tr>
            </thead>
            <tbody>
              {diligences.map((diligence) => {
                const overdue = isLate(diligence, now);
                return (
                  <tr key={diligence.id} className={overdue ? "bg-red-50/40" : undefined}>
                    <td>
                      <Link
                        href={`/projets/${project.id}/diligences/${diligence.id}`}
                        className="font-medium text-brand-700 hover:underline"
                      >
                        {diligence.title}
                      </Link>
                      {diligence.description && <p className="text-xs text-zinc-500">{diligence.description}</p>}
                      {diligence.proofUrl && (
                        <a href={diligence.proofUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-brand-600 hover:underline">
                          Preuve
                        </a>
                      )}
                    </td>
                    <td>{diligence.origin ?? "—"}</td>
                    <td className="whitespace-nowrap">
                      {diligence.owner ? displayName(diligence.owner) : "—"}
                      {diligence.contributions.length > 1 && (
                        <p className="text-xs text-zinc-500">+ {diligence.contributions.length - 1} contributeur(s)</p>
                      )}
                    </td>
                    <td className="w-32"><ProgressBar value={Number(diligence.progress)} /></td>
                    <td className={`whitespace-nowrap ${overdue ? "font-semibold text-red-600" : ""}`}>
                      {formatDate(diligence.dueDate)}
                      {overdue && <Badge tone="red">En retard</Badge>}
                      {diligence.closedAt && (
                        <p className="text-xs text-zinc-400">clôturée le {formatDate(diligence.closedAt)}</p>
                      )}
                    </td>
                    <td><RefBadge item={diligence.status} /></td>
                    <td><RefBadge item={diligence.priority} /></td>
                    {editable && (
                      <td className="relative text-right">
                        <details className="inline-block">
                          <summary className="btn btn-secondary cursor-pointer list-none px-2 py-1 text-xs">Modifier</summary>
                          <div className="absolute right-0 z-10 mt-2 w-[min(46rem,85vw)] space-y-4 rounded-xl border border-zinc-200 bg-white p-4 text-left shadow-lg">
                            <ActionForm action={saveDiligence.bind(null, project.id, diligence.id)}>
                              <DiligenceFields
                                values={diligence}
                                statuses={statusOptions}
                                priorities={priorityOptions}
                                people={people}
                                validators={validators}
                                committees={committees}
                                meetings={meetingOptions}
                              />
                            </ActionForm>
                            <form action={deleteDiligence.bind(null, project.id, diligence.id)} className="border-t border-zinc-100 pt-3">
                              <SubmitButton className="btn btn-danger" pendingLabel="…" confirm={`Supprimer « ${diligence.title} » ?`}>
                                Supprimer
                              </SubmitButton>
                            </form>
                          </div>
                        </details>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      <p className="text-xs text-zinc-500">
        Ouvrir une diligence donne accès aux contributions, au dépôt de justificatifs et au circuit de validation.
        L’avancement est consolidé à partir des contributions pondérées. Le retard est calculé hors diligences
        suspendues, validées, clôturées ou annulées.
      </p>
    </div>
  );
}
