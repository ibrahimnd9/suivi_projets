import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser, displayName } from "@/lib/auth/session";
import { canEditProject } from "@/lib/auth/permissions";
import { getVisibleProject } from "@/lib/projects";
import {
  INCIDENT_SEVERITY_LABELS,
  INCIDENT_SEVERITY_TONES,
  INCIDENT_STATUS_LABELS,
  INCIDENT_STATUS_TONES,
  availableIncidentTransitions,
  incidentRoles,
  isIncidentOpen,
} from "@/lib/incidents";
import { Badge, EmptyState, RefBadge, formatDateTime } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { TransitionActions } from "@/components/transition-actions";
import {
  changeIncidentStatus,
  declareIncident,
  deleteIncident,
  setCorrectiveAction,
  updateIncident,
} from "@/app/(app)/projets/incident-actions";
import { IncidentSeverity } from "@/generated/prisma/enums";

type Option = { id: string; label: string };

/** Valeur d'un champ date-heure local (fuseau de l'application). */
const asInputDateTime = (d: Date) => {
  const local = new Date(d.toLocaleString("en-US", { timeZone: process.env.APP_TIMEZONE ?? "Africa/Dakar" }));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}T${pad(local.getHours())}:${pad(local.getMinutes())}`;
};

function IncidentFields({
  values,
  categories,
  risks,
  people,
  canAssign,
  withRootCause,
  defaultOccurredAt,
}: {
  values?: {
    title: string;
    description: string;
    occurredAt: Date;
    severity: IncidentSeverity;
    categoryId: string | null;
    impact: string | null;
    immediateActions: string | null;
    riskId: string | null;
    ownerId: string | null;
    rootCause: string | null;
  };
  categories: Option[];
  risks: Option[];
  people: Option[];
  canAssign: boolean;
  withRootCause?: boolean;
  defaultOccurredAt: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label">Intitulé *</label>
        <input name="title" defaultValue={values?.title} required className="input" />
      </div>
      <div>
        <label className="label">Survenu le *</label>
        <input
          name="occurredAt"
          type="datetime-local"
          required
          defaultValue={values ? asInputDateTime(values.occurredAt) : defaultOccurredAt}
          max={defaultOccurredAt}
          className="input"
        />
      </div>
      <div>
        <label className="label">Gravité *</label>
        <select name="severity" defaultValue={values?.severity ?? "MINEURE"} className="input">
          {Object.entries(INCIDENT_SEVERITY_LABELS).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
      </div>
      <div className="sm:col-span-2">
        <label className="label">Ce qui s’est passé *</label>
        <textarea name="description" rows={3} required minLength={10} defaultValue={values?.description} className="input" />
      </div>
      <div>
        <label className="label">Catégorie</label>
        <select name="categoryId" defaultValue={values?.categoryId ?? ""} className="input">
          <option value="">—</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label">Risque du registre qui s’est réalisé</label>
        <select name="riskId" defaultValue={values?.riskId ?? ""} className="input">
          <option value="">— Aucun —</option>
          {risks.map((r) => (
            <option key={r.id} value={r.id}>{r.label}</option>
          ))}
        </select>
      </div>
      <div className="sm:col-span-2">
        <label className="label">Conséquences constatées</label>
        <textarea name="impact" rows={2} defaultValue={values?.impact ?? ""} className="input" />
      </div>
      <div className="sm:col-span-2">
        <label className="label">Mesures prises immédiatement</label>
        <textarea name="immediateActions" rows={2} defaultValue={values?.immediateActions ?? ""} className="input" />
      </div>
      {withRootCause && (
        <div className="sm:col-span-2">
          <label className="label">Cause identifiée</label>
          <textarea name="rootCause" rows={2} defaultValue={values?.rootCause ?? ""} className="input" />
        </div>
      )}
      {canAssign && (
        <div>
          <label className="label">Responsable du traitement</label>
          <select name="ownerId" defaultValue={values?.ownerId ?? ""} className="input">
            <option value="">— À désigner —</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

export default async function ProjectIncidentsPage({ params, searchParams }: PageProps<"/projets/[id]/incidents">) {
  const user = await requireUser();
  const { id } = await params;
  const project = await getVisibleProject(id, user);
  if (!project) notFound();
  const chef = canEditProject(user, project);
  const sp = await searchParams;
  const showAll = sp.tous === "1";

  const [incidents, categories, risks, diligences] = await Promise.all([
    db.incident.findMany({
      where: { projectId: id },
      include: {
        owner: true,
        reportedBy: true,
        category: true,
        risk: true,
        diligences: { include: { status: true, owner: true }, orderBy: { dueDate: "asc" } },
      },
      orderBy: [{ occurredAt: "desc" }],
    }),
    db.refItem.findMany({ where: { kind: "RISK_CATEGORY", active: true }, orderBy: { sortOrder: "asc" } }),
    db.risk.findMany({ where: { projectId: id }, orderBy: { title: "asc" }, select: { id: true, title: true, kind: true } }),
    db.diligence.findMany({ where: { projectId: id, incidentId: null }, orderBy: { title: "asc" }, select: { id: true, title: true } }),
  ]);

  // Les externes n'interviennent pas sur les incidents (SF-02).
  const people = project.members
    .filter((m) => m.user.profile !== "EXTERNE" && m.user.active)
    .map((m) => ({ id: m.userId, label: displayName(m.user) }));
  const categoryOptions = categories.map((c) => ({ id: c.id, label: c.label }));
  const riskOptions = risks.map((r) => ({ id: r.id, label: `${r.kind === "PROBLEME" ? "Problème" : "Risque"} — ${r.title}` }));
  const nowInput = asInputDateTime(new Date());

  const open = incidents.filter((i) => isIncidentOpen(i.status));
  const criticalOpen = open.filter((i) => i.severity === "CRITIQUE");
  const resolved = incidents.filter((i) => i.resolvedAt);
  const avgResolutionHours = resolved.length
    ? resolved.reduce((sum, i) => sum + (i.resolvedAt!.getTime() - i.occurredAt.getTime()) / 3_600_000, 0) / resolved.length
    : null;
  const shown = showAll ? incidents : open;

  // Les ouverts d'abord, les plus graves en tête.
  const severityOrder = { CRITIQUE: 0, MAJEURE: 1, MINEURE: 2 } as const;
  shown.sort(
    (a, b) =>
      Number(!isIncidentOpen(a.status)) - Number(!isIncidentOpen(b.status)) ||
      severityOrder[a.severity] - severityOrder[b.severity] ||
      b.occurredAt.getTime() - a.occurredAt.getTime(),
  );

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-4">
        {[
          ["Incidents déclarés", incidents.length, "text-brand-700"],
          ["Ouverts", open.length, open.length ? "text-amber-600" : "text-brand-700"],
          ["Critiques ouverts", criticalOpen.length, criticalOpen.length ? "text-red-600" : "text-brand-700"],
          [
            "Délai moyen de résolution",
            avgResolutionHours === null
              ? "—"
              : avgResolutionHours < 48
                ? `${Math.round(avgResolutionHours)} h`
                : `${Math.round(avgResolutionHours / 24)} j`,
            "text-brand-700",
          ],
        ].map(([label, value, tone]) => (
          <div key={label as string} className="card p-4">
            <p className="text-sm text-zinc-500">{label}</p>
            <p className={`mt-1 text-2xl font-bold ${tone}`}>{value}</p>
          </div>
        ))}
      </div>

      <details className="card p-5" open={incidents.length === 0}>
        <summary className="cursor-pointer list-none font-semibold text-brand-800">+ Déclarer un incident</summary>
        <p className="mt-2 text-sm text-zinc-500">
          Un incident est un événement survenu (panne, défaillance, non-conformité…). Pour une éventualité, utilisez
          l’onglet Risques. Le chef de projet est prévenu dès la déclaration.
        </p>
        <div className="mt-4">
          <ActionForm action={declareIncident.bind(null, project.id)} submitLabel="Déclarer l’incident" resetOnSuccess>
            <IncidentFields
              categories={categoryOptions}
              risks={riskOptions}
              people={people}
              canAssign={chef}
              defaultOccurredAt={nowInput}
            />
          </ActionForm>
        </div>
      </details>

      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-brand-800">
          {showAll ? `Tous les incidents (${incidents.length})` : `Incidents ouverts (${open.length})`}
        </h2>
        <Link href={showAll ? `/projets/${id}/incidents` : `/projets/${id}/incidents?tous=1`} className="text-sm text-brand-600 hover:underline">
          {showAll ? "Ouverts seulement" : `Afficher aussi les résolus et clos (${incidents.length - open.length})`}
        </Link>
      </div>

      {shown.length === 0 ? (
        <div className="card">
          <EmptyState>{showAll ? "Aucun incident déclaré." : "Aucun incident ouvert."}</EmptyState>
        </div>
      ) : (
        shown.map((incident) => {
          const roles = incidentRoles(user, incident, project);
          const transitions = availableIncidentTransitions(user, incident, project);
          const editable = (roles.chef || roles.traitement) && incident.status !== "CLOS";
          return (
            <article key={incident.id} id={`incident-${incident.id}`} className="card scroll-mt-4 p-5">
              <header className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-xs text-zinc-400">{incident.code}</p>
                  <h3 className="font-semibold text-brand-800">{incident.title}</h3>
                  <p className="text-xs text-zinc-500">
                    Survenu le {formatDateTime(incident.occurredAt)} · déclaré par{" "}
                    {incident.reportedBy ? displayName(incident.reportedBy) : "—"} le {formatDateTime(incident.createdAt)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={INCIDENT_SEVERITY_TONES[incident.severity]}>{INCIDENT_SEVERITY_LABELS[incident.severity]}</Badge>
                  <Badge tone={INCIDENT_STATUS_TONES[incident.status]}>{INCIDENT_STATUS_LABELS[incident.status]}</Badge>
                  {incident.category && <RefBadge item={incident.category} />}
                </div>
              </header>

              <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <dt className="text-xs text-zinc-500">Ce qui s’est passé</dt>
                  <dd className="whitespace-pre-line">{incident.description}</dd>
                </div>
                {[
                  ["Conséquences", incident.impact],
                  ["Mesures immédiates", incident.immediateActions],
                  ["Cause identifiée", incident.rootCause],
                  ["Solution apportée", incident.resolution],
                ]
                  .filter(([, value]) => value)
                  .map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-xs text-zinc-500">{label}</dt>
                      <dd className="whitespace-pre-line">{value}</dd>
                    </div>
                  ))}
                <div>
                  <dt className="text-xs text-zinc-500">Responsable du traitement</dt>
                  <dd>{incident.owner ? displayName(incident.owner) : <span className="text-amber-600">À désigner</span>}</dd>
                </div>
                {incident.risk && (
                  <div>
                    <dt className="text-xs text-zinc-500">Risque réalisé</dt>
                    <dd>
                      <Link href={`/projets/${id}/risques`} className="text-brand-700 hover:underline">{incident.risk.title}</Link>
                    </dd>
                  </div>
                )}
                {incident.resolvedAt && (
                  <div>
                    <dt className="text-xs text-zinc-500">Résolu le</dt>
                    <dd>{formatDateTime(incident.resolvedAt)}</dd>
                  </div>
                )}
              </dl>

              <section className="mt-4 border-t border-zinc-100 pt-3">
                <h4 className="mb-2 text-sm font-semibold text-brand-800">Actions correctives ({incident.diligences.length})</h4>
                {incident.diligences.length === 0 ? (
                  <p className="text-sm text-zinc-500">Aucune diligence rattachée.</p>
                ) : (
                  <ul className="space-y-1 text-sm">
                    {incident.diligences.map((d) => (
                      <li key={d.id} className="flex flex-wrap items-center justify-between gap-2">
                        <span>
                          <Link href={`/projets/${id}/diligences/${d.id}`} className="text-brand-700 hover:underline">{d.title}</Link>
                          <span className="text-xs text-zinc-500"> · {d.owner ? displayName(d.owner) : "sans responsable"}</span>
                        </span>
                        <span className="flex items-center gap-2">
                          <RefBadge item={d.status} />
                          {editable && (
                            <ActionForm action={setCorrectiveAction.bind(null, id, incident.id)} submitLabel="Retirer" className="flex items-center gap-2">
                              <input type="hidden" name="diligenceId" value={d.id} />
                              <input type="hidden" name="detach" value="1" />
                            </ActionForm>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {editable && diligences.length > 0 && (
                  <ActionForm action={setCorrectiveAction.bind(null, id, incident.id)} submitLabel="Rattacher" className="mt-2 flex flex-wrap items-center gap-2">
                    <select name="diligenceId" className="input w-80" required defaultValue="" aria-label="Diligence corrective">
                      <option value="" disabled>Rattacher une diligence existante…</option>
                      {diligences.map((d) => (
                        <option key={d.id} value={d.id}>{d.title}</option>
                      ))}
                    </select>
                  </ActionForm>
                )}
                {editable && (
                  <p className="mt-1 text-xs text-zinc-500">
                    Pour une nouvelle action, créez la diligence dans l’onglet{" "}
                    <Link href={`/projets/${id}/diligences`} className="text-brand-600 hover:underline">Diligences</Link>, puis rattachez-la ici.
                  </p>
                )}
              </section>

              {transitions.length > 0 && (
                <section className="mt-4 border-t border-zinc-100 pt-3">
                  <TransitionActions action={changeIncidentStatus.bind(null, id, incident.id)} transitions={transitions} />
                </section>
              )}

              {editable && (
                <details className="mt-4 border-t border-zinc-100 pt-3">
                  <summary className="cursor-pointer text-sm text-brand-600">
                    {roles.chef ? "Modifier l’incident" : "Compléter l’analyse"}
                  </summary>
                  <div className="mt-3">
                    {roles.chef ? (
                      <ActionForm action={updateIncident.bind(null, id, incident.id)} submitLabel="Enregistrer">
                        <IncidentFields
                          values={incident}
                          categories={categoryOptions}
                          risks={riskOptions}
                          people={people}
                          canAssign
                          withRootCause
                          defaultOccurredAt={nowInput}
                        />
                      </ActionForm>
                    ) : (
                      <ActionForm action={updateIncident.bind(null, id, incident.id)} submitLabel="Enregistrer">
                        <div className="grid gap-3">
                          {(
                            [
                              ["impact", "Conséquences constatées", incident.impact],
                              ["immediateActions", "Mesures prises immédiatement", incident.immediateActions],
                              ["rootCause", "Cause identifiée", incident.rootCause],
                            ] as const
                          ).map(([name, label, value]) => (
                            <div key={name}>
                              <label className="label">{label}</label>
                              <textarea name={name} rows={2} defaultValue={value ?? ""} className="input" />
                            </div>
                          ))}
                        </div>
                      </ActionForm>
                    )}
                    {roles.chef && (
                      <form action={deleteIncident.bind(null, id, incident.id)} className="mt-3">
                        <SubmitButton
                          className="btn btn-danger px-2 py-1 text-xs"
                          pendingLabel="…"
                          confirm={`Supprimer l’incident ${incident.code} ? Réservé aux doublons et erreurs de saisie.`}
                        >
                          Supprimer l’incident
                        </SubmitButton>
                      </form>
                    )}
                  </div>
                </details>
              )}
            </article>
          );
        })
      )}
    </div>
  );
}
