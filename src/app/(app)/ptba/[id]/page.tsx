import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireUser, displayName } from "@/lib/auth/session";
import { can, canEditProject } from "@/lib/auth/permissions";
import { activityAtRisk, activityBudget, activityInclude, computeActivityProgress, imputedAmounts, isActivityLate, prerequisiteAtRisk } from "@/lib/ptba";
import { canManageExecution, canReviewDeliverable, canSubmitDeliverable, canUpdatePrerequisite } from "@/lib/ptba-execution";
import { BudgetForm, BudgetLinesTable, DeliverablesSection, PrerequisitesSection, RolesSection } from "./execution";
import { visibleProjectsWhere } from "@/lib/projects";
import { recordView } from "@/lib/audit";
import { ActionForm } from "@/components/action-form";
import { removeProjectLink, saveProjectLink } from "../link-actions";
import {
  PTBA_ACTIVITY_STATUS_LABELS,
  PTBA_ACTIVITY_STATUS_TONES,
  PTBA_YEAR_STATUS_LABELS,
  QUARTERS,
} from "@/lib/strategy-labels";
import { auditAction, READ_ACTIONS } from "@/lib/audit-labels";
import { Badge, EmptyState, PageHeader, ProgressBar, RefBadge, formatAmount, formatDate, formatDateTime } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { ActivityForm } from "../activity-form";
import { loadStructure, selectableResults } from "@/lib/ptba-structure";
import { deleteActivity, saveActivity, setActivityStatus } from "../actions";

export async function generateMetadata({ params }: PageProps<"/ptba/[id]">) {
  const { id } = await params;
  const activity = await db.ptbaActivity.findUnique({ where: { id }, select: { code: true, name: true } });
  return { title: activity ? `${activity.code} — ${activity.name}` : "Activité PTBA" };
}

const asInputDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export default async function PtbaActivityPage({ params }: PageProps<"/ptba/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const activity = await db.ptbaActivity.findUnique({ where: { id }, include: activityInclude });
  if (!activity) notFound();

  await recordView(user, "Activité PTBA", activity.id, `${activity.code} — ${activity.name}`);
  const editable = can(user.profile, "ptba.manage") && activity.year.status !== "CLOS";
  const yearOpen = activity.year.status !== "CLOS";
  const now = new Date();
  const progress = computeActivityProgress(activity);
  const budget = activityBudget(activity);
  const late = isActivityLate(activity, now);
  const atRisk = activityAtRisk(activity, now);
  const canManage = canManageExecution(user, activity.roles);

  const person = { select: { id: true, firstName: true, lastName: true, active: true } } as const;
  const [roles, deliverables, prerequisites, refs] = await Promise.all([
    db.ptbaActivityRole.findMany({
      where: { activityId: id },
      orderBy: [{ endDate: { sort: "desc", nulls: "first" } }, { startDate: "desc" }],
      include: { user: person, assignedBy: person },
    }),
    db.ptbaDeliverable.findMany({
      where: { activityId: id },
      orderBy: { rank: "asc" },
      include: { type: true, producer: person, validator: person, submittedBy: person, validatedBy: person },
    }),
    db.ptbaPrerequisite.findMany({ where: { activityId: id }, orderBy: { rank: "asc" }, include: { category: true, owner: person } }),
    db.refItem.findMany({
      where: { kind: { in: ["PTBA_BUDGET_NATURE", "PTBA_DELIVERABLE_TYPE", "PTBA_PREREQUISITE_CATEGORY"] } },
      orderBy: { sortOrder: "asc" },
    }),
  ]);
  const refOptions = (kind: string) => refs.filter((r) => r.kind === kind).map((r) => ({ id: r.id, label: r.label, active: r.active }));

  const [structure, people, directions, priorities, history, visibleProjects, yearShares] = await Promise.all([
    loadStructure(activity.yearId),
    db.user.findMany({ where: { active: true, profile: { not: "EXTERNE" } }, orderBy: [{ lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }),
    db.direction.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.refItem.findMany({ where: { kind: "PRIORITY", active: true }, orderBy: { sortOrder: "asc" } }),
    db.auditLog.findMany({ where: { entity: "Activité PTBA", entityId: id, action: { notIn: READ_ACTIONS } }, orderBy: { createdAt: "desc" }, take: 10 }),
    db.project.findMany({
      where: visibleProjectsWhere(user),
      orderBy: { code: "asc" },
      select: { id: true, code: true, name: true, ownerId: true, leadId: true, directionId: true },
    }),
    // Part de chaque projet déjà imputée aux activités de l'exercice (plafond de 100 %).
    db.ptbaProjectLink.groupBy({ by: ["projectId"], where: { activity: { yearId: activity.yearId } }, _sum: { contribution: true } }),
  ]);
  const visibleIds = new Set(visibleProjects.map((p) => p.id));
  const usedShare = new Map(yearShares.map((g) => [g.projectId, Number(g._sum.contribution ?? 0)]));
  const canLink = (project: { ownerId: string | null; leadId: string | null; directionId: string | null }) =>
    yearOpen && (can(user.profile, "ptba.manage") || canEditProject(user, project));
  const linkedIds = new Set(activity.projectLinks.map((l) => l.projectId));
  const linkable = visibleProjects
    .filter((p) => !linkedIds.has(p.id) && canLink(p))
    .map((p) => ({ ...p, remaining: Math.max(0, 100 - (usedShare.get(p.id) ?? 0)) }))
    .filter((p) => p.remaining > 0);


  return (
    <>
      <PageHeader
        title={activity.name}
        description={`${activity.code} · ${activity.year.label} (${PTBA_YEAR_STATUS_LABELS[activity.year.status]})`}
        actions={<Link href={`/ptba?exercice=${activity.yearId}`} className="btn btn-secondary">Retour au PTBA</Link>}
      />

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <Badge tone={PTBA_ACTIVITY_STATUS_TONES[activity.status]}>{PTBA_ACTIVITY_STATUS_LABELS[activity.status]}</Badge>
        {activity.priority && <RefBadge item={activity.priority} />}
        {late && <Badge tone="red">En retard</Badge>}
        {atRisk && <Badge tone="red">Préalable bloquant non levé</Badge>}
        <span className="text-sm text-zinc-500">
          {formatDate(activity.startDate)} → {formatDate(activity.endDate)}
          {activity.direction && ` · ${activity.direction.name}`}
        </span>
        {editable && (
          <form action={setActivityStatus.bind(null, activity.id)} className="ml-auto flex items-center gap-2">
            <select name="status" defaultValue={activity.status} className="input w-48 py-1" aria-label="Changer le statut">
              {Object.entries(PTBA_ACTIVITY_STATUS_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
            <SubmitButton className="btn btn-secondary px-2 py-1 text-xs" pendingLabel="…">Appliquer</SubmitButton>
          </form>
        )}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <section className="card p-6">
            <h2 className="mb-3 font-semibold text-brand-800">Identification</h2>
            {activity.description && <p className="mb-4 text-sm whitespace-pre-line text-zinc-700">{activity.description}</p>}
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {[
                ["Axe stratégique", activity.ptbaResult ? `${activity.ptbaResult.objective.axis.code} — ${activity.ptbaResult.objective.axis.name}` : "—"],
                ["Objectif", activity.ptbaResult ? `${activity.ptbaResult.objective.code} — ${activity.ptbaResult.objective.name}` : "—"],
                ["Résultat attendu", activity.ptbaResult ? `${activity.ptbaResult.code} — ${activity.ptbaResult.statement}` : "Non rattachée"],
                ["IOV contributifs", activity.indicators.map((i) => `${i.indicator.code} — ${i.indicator.name}`).join(" ; ") || "—"],
                ["Responsable principal", activity.owner ? `${displayName(activity.owner)}${activity.owner.active ? "" : " (compte désactivé)"}` : "—"],
                ["Direction", activity.direction?.name ?? "—"],
                ["Trimestres", QUARTERS.filter((q) => activity[q.key]).map((q) => q.label).join(", ") || "—"],
                ...(activity.legacyCode ? [["Ancien code", activity.legacyCode]] : []),
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-4 border-b border-zinc-50 py-1">
                  <dt className="text-zinc-500">{label}</dt>
                  <dd className="text-right font-medium">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="card p-6">
            <h2 className="mb-3 font-semibold text-brand-800">Avancement</h2>
            <ProgressBar value={progress.value} />
            <p className="mt-2 text-sm text-zinc-600">
              {progress.source === "manuel" && "Valeur saisie manuellement."}
              {progress.source === "projets" &&
                `Calculé à partir de ${activity.projectLinks.length} projet(s) lié(s), au prorata de leur contribution.`}
              {progress.source === "aucun" && "Aucun projet lié : rattachez un projet ou saisissez l’avancement."}
              {activity.progressComment && ` ${activity.progressComment}`}
            </p>
          </section>

          <section className="card p-6">
            <h2 className="mb-3 font-semibold text-brand-800">Budget consolidé</h2>
            <div className="grid gap-4 sm:grid-cols-4">
              {[
                ["Prévu", formatAmount(budget.planned)],
                ["Engagé", formatAmount(budget.committed)],
                ["Consommé", formatAmount(budget.paid)],
                ["Solde", formatAmount(budget.variance)],
              ].map(([label, value]) => (
                <div key={label}>
                  <p className="text-sm text-zinc-500">{label}{label === "Solde" && <span className="text-xs"> (prévu − consommé)</span>}</p>
                  <p className={`text-lg font-bold ${label === "Solde" && budget.variance < 0 ? "text-red-600" : "text-brand-700"}`}>{value}</p>
                </div>
              ))}
            </div>
            <div className="mt-4">
              <p className="mb-1 text-xs text-zinc-500">Taux d’exécution budgétaire (consommé / prévu)</p>
              {budget.executionRate === null ? (
                <p className="text-sm font-medium text-zinc-500">Non calculable : aucun budget prévu.</p>
              ) : (
                <ProgressBar value={budget.executionRate} />
              )}
            </div>
            <p className="mt-2 text-xs text-zinc-500">Disponible après engagements : {formatAmount(budget.balance)}.</p>
            {budget.balance < 0 && (
              <p className="mt-2 text-sm text-red-600">Dépassement : les engagements et dépenses excèdent le budget prévu de l’activité.</p>
            )}

            <h3 className="mt-5 mb-2 text-sm font-semibold text-brand-800">Origine de l’exécution</h3>
            <table className="data-table">
              <thead>
                <tr><th>Source</th><th>Part</th><th>Budget imputé</th><th>Engagé</th><th>Consommé</th></tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    Saisie directe (hors projets)
                    {activity.spendingUpdatedAt && (
                      <p className="text-xs text-zinc-500">
                        {activity.spendingSource ?? "Source non précisée"} · mis à jour le {formatDate(activity.spendingUpdatedAt)}
                      </p>
                    )}
                  </td>
                  <td>—</td>
                  <td>—</td>
                  <td className="whitespace-nowrap">{formatAmount(budget.directCommitted)}</td>
                  <td className="whitespace-nowrap">{formatAmount(budget.directPaid)}</td>
                </tr>
                {activity.projectLinks.map((link) => {
                  const imputed = imputedAmounts(link);
                  return (
                    <tr key={link.id}>
                      <td>{link.project.code} — {link.project.name}</td>
                      <td>{Number(link.contribution)} %</td>
                      <td className="whitespace-nowrap">{formatAmount(imputed.budget)}</td>
                      <td className="whitespace-nowrap">{formatAmount(imputed.committed)}</td>
                      <td className="whitespace-nowrap">{formatAmount(imputed.spent)}</td>
                    </tr>
                  );
                })}
                <tr className="font-semibold">
                  <td>Total</td>
                  <td />
                  <td className="whitespace-nowrap">{formatAmount(budget.projectsBudget)}</td>
                  <td className="whitespace-nowrap">{formatAmount(budget.committed)}</td>
                  <td className="whitespace-nowrap">{formatAmount(budget.paid)}</td>
                </tr>
              </tbody>
            </table>
            {activity.projectLinks.length > 0 && Math.abs(budget.projectsBudget - budget.planned) >= 1 && (
              <p className={`mt-2 text-sm ${budget.projectsBudget > budget.planned ? "text-amber-700" : "text-zinc-600"}`}>
                Budgets des projets imputés : {formatAmount(budget.projectsBudget)}, soit{" "}
                {budget.projectsBudget > budget.planned ? "au-delà" : "en deçà"} du prévu de l’activité de{" "}
                {formatAmount(Math.abs(budget.projectsBudget - budget.planned))}.
              </p>
            )}

            <h3 className="mt-5 mb-2 text-sm font-semibold text-brand-800">Prévu par nature de dépense</h3>
            <BudgetLinesTable natures={refOptions("PTBA_BUDGET_NATURE")} lines={activity.budgetLines} planned={budget.planned} />
            {editable && (
              <BudgetForm
                activityId={activity.id}
                natures={refOptions("PTBA_BUDGET_NATURE")}
                lines={activity.budgetLines}
                committed={activity.committed}
                paid={activity.paid}
                spendingSource={activity.spendingSource}
              />
            )}
          </section>

          <RolesSection
            activityId={activity.id}
            roles={roles}
            people={people}
            canManage={canManage}
            canSetPrincipal={can(user.profile, "ptba.manage")}
            editable={yearOpen}
          />

          <DeliverablesSection
            activityId={activity.id}
            people={people}
            types={refOptions("PTBA_DELIVERABLE_TYPE")}
            canManage={canManage}
            editable={yearOpen}
            deliverables={deliverables.map((d) => ({
              ...d,
              canSubmit: canSubmitDeliverable(user, activity.roles, d),
              canReview: canReviewDeliverable(user, activity.roles, d),
            }))}
          />

          <PrerequisitesSection
            activityId={activity.id}
            people={people}
            categories={refOptions("PTBA_PREREQUISITE_CATEGORY")}
            canManage={canManage}
            editable={yearOpen}
            prerequisites={prerequisites.map((p) => ({
              ...p,
              atRisk: prerequisiteAtRisk(p, activity, now),
              canUpdate: canUpdatePrerequisite(user, activity.roles, p),
            }))}
          />

          {editable && (
            <section className="card p-6">
              <h2 className="mb-4 font-semibold text-brand-800">Modifier l’activité</h2>
              <ActivityForm
                action={saveActivity.bind(null, activity.id)}
                yearId={activity.yearId}
                year={activity.year.year}
                bounds={{
                  start: asInputDate(activity.year.startDate) ?? `${activity.year.year}-01-01`,
                  end: asInputDate(activity.year.endDate) ?? `${activity.year.year}-12-31`,
                }}
                submitLabel="Enregistrer"
                results={selectableResults(structure).filter((r) => !structure.some((a) => a.unclassified && a.objectives.some((o) => o.results.some((x) => x.id === r.id))))}
                people={people.map((p) => ({ id: p.id, label: `${p.lastName.toUpperCase()} ${p.firstName}` }))}
                directions={directions.map((d) => ({ id: d.id, label: d.name }))}
                priorities={priorities.map((p) => ({ id: p.id, label: p.label }))}
                values={{
                  code: activity.code,
                  legacyCode: activity.legacyCode,
                  name: activity.name,
                  description: activity.description,
                  resultId: activity.ptbaResult?.objective.axis.unclassified ? null : activity.ptbaResultId,
                  indicatorIds: activity.indicators.map((i) => i.indicatorId),
                  ownerId: activity.ownerId,
                  directionId: activity.directionId,
                  startDate: asInputDate(activity.startDate),
                  endDate: asInputDate(activity.endDate),
                  priorityId: activity.priorityId,
                  status: activity.status,
                  progressManual: activity.progressManual === null ? null : String(activity.progressManual),
                  progressComment: activity.progressComment,
                }}
              />
              <form action={deleteActivity.bind(null, activity.id)} className="mt-4 border-t border-zinc-100 pt-4">
                <SubmitButton
                  className="btn btn-danger"
                  pendingLabel="Suppression…"
                  confirm={`Supprimer l’activité « ${activity.code} — ${activity.name} » ?`}
                >
                  Supprimer l’activité
                </SubmitButton>
              </form>
            </section>
          )}
        </div>

        <div className="space-y-6">
          <section className="card p-6">
            <h2 className="mb-3 font-semibold text-brand-800">Projets contributeurs ({activity.projectLinks.length})</h2>
            {activity.projectLinks.length === 0 ? (
              <EmptyState>Aucun projet lié.</EmptyState>
            ) : (
              <ul className="space-y-4 text-sm">
                {activity.projectLinks.map((link) => {
                  const visible = visibleIds.has(link.projectId);
                  const manageable = visible && canLink(link.project);
                  return (
                    <li key={link.id} className="border-b border-zinc-50 pb-3">
                      <div className="flex items-center justify-between gap-3">
                        {visible ? (
                          <Link href={`/projets/${link.projectId}/budget`} className="font-medium text-brand-700 hover:underline">
                            {link.project.code}
                          </Link>
                        ) : (
                          <span className="font-medium">{link.project.code}</span>
                        )}
                        <span className="text-zinc-500">{Number(link.contribution)} %</span>
                      </div>
                      <p className="text-xs text-zinc-500">{link.project.name}</p>
                      <ProgressBar value={Number(link.project.progress)} className="mt-1" />
                      {link.comment && <p className="mt-1 text-xs text-zinc-500">{link.comment}</p>}
                      {manageable && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-xs text-brand-600">Modifier la part ou retirer</summary>
                          <ActionForm action={saveProjectLink} submitLabel="Enregistrer" className="mt-2 space-y-2">
                            <input type="hidden" name="activityId" value={activity.id} />
                            <input type="hidden" name="projectId" value={link.projectId} />
                            <label className="label">Part imputée (%)</label>
                            <input name="contribution" inputMode="decimal" defaultValue={Number(link.contribution)} className="input" />
                            <input name="comment" defaultValue={link.comment ?? ""} placeholder="Commentaire" className="input" />
                          </ActionForm>
                          <form action={removeProjectLink.bind(null, link.id)} className="mt-2">
                            <SubmitButton
                              className="btn btn-danger px-2 py-1 text-xs"
                              pendingLabel="…"
                              confirm={`Retirer ${link.project.code} de l’activité ${activity.code} ?`}
                            >
                              Retirer le projet
                            </SubmitButton>
                          </form>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {linkable.length > 0 && (
              <details className="mt-4 border-t border-zinc-100 pt-3">
                <summary className="cursor-pointer text-sm font-medium text-brand-700">+ Rattacher un projet</summary>
                <ActionForm action={saveProjectLink} submitLabel="Rattacher" className="mt-3 space-y-2" resetOnSuccess>
                  <input type="hidden" name="activityId" value={activity.id} />
                  <label className="label">Projet</label>
                  <select name="projectId" className="input" required defaultValue="">
                    <option value="" disabled>Choisir…</option>
                    {linkable.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.name} (reste {Math.round(p.remaining * 100) / 100} %)
                      </option>
                    ))}
                  </select>
                  <label className="label">Part du projet imputée à l’activité (%)</label>
                  <input name="contribution" inputMode="decimal" defaultValue="100" className="input" />
                  <input name="comment" placeholder="Commentaire (facultatif)" className="input" />
                </ActionForm>
                <p className="mt-2 text-xs text-zinc-500">
                  Un projet peut contribuer à plusieurs activités ; ses parts sur un même exercice ne dépassent pas 100 %.
                </p>
              </details>
            )}
          </section>

          <section className="card p-6">
            <h2 className="mb-3 font-semibold text-brand-800">Historique</h2>
            {history.length === 0 ? (
              <p className="text-sm text-zinc-500">Aucune modification enregistrée.</p>
            ) : (
              <ol className="space-y-3 text-sm">
                {history.map((entry) => (
                  <li key={entry.id} className="border-l-2 border-brand-200 pl-3">
                    <p className="text-xs text-zinc-500">
                      {formatDateTime(entry.createdAt)} · {entry.userName ?? "Système"}
                    </p>
                    <p>
                      {entry.field ? (
                        <>
                          <span className="font-medium">{entry.field}</span> : {entry.oldValue ?? "—"} → {entry.newValue ?? "—"}
                        </>
                      ) : (
                        auditAction(entry.action).label
                      )}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
