import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser, displayName } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { visibleProjectsWhere } from "@/lib/projects";
import { activityAtRisk, activityBudget, activityInclude, activityOrder, computeActivityProgress, defaultPtbaYear, isActivityLate, ptbaTotals } from "@/lib/ptba";
import { PTBA_ACTIVITY_STATUS_LABELS, PTBA_ACTIVITY_STATUS_TONES, QUARTERS } from "@/lib/strategy-labels";
import { loadStructure, selectableResults } from "@/lib/ptba-structure";
import { inactiveHoldings } from "@/lib/ptba-execution";
import { Badge, EmptyState, PageHeader, ProgressBar, RefBadge, formatAmount, formatDate } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { ActivityForm } from "./activity-form";
import { saveActivity } from "./actions";
import { duplicatePtbaYear } from "./structure-actions";
import { PtbaNav, YearForm } from "./structure-forms";
import type { Prisma } from "@/generated/prisma/client";

export const metadata: Metadata = { title: "PTBA" };

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export default async function PtbaPage({ searchParams }: PageProps<"/ptba">) {
  const user = await requireUser();
  const editable = can(user.profile, "ptba.manage");
  const sp = await searchParams;

  const years = await db.ptbaYear.findMany({ orderBy: { year: "desc" }, include: { _count: { select: { activities: true } } } });
  const selected = years.find((y) => y.id === str(sp.exercice)) ?? (await defaultPtbaYear());

  const axisFilter = str(sp.axe);
  const objectiveFilter = str(sp.objectif);
  const resultFilter = str(sp.resultat);
  const directionFilter = str(sp.direction);
  const ownerFilter = str(sp.responsable);
  const statusFilter = str(sp.statut);
  const quarterFilter = str(sp.trimestre);
  const projectFilter = str(sp.projet);
  const q = str(sp.q).trim();

  const where: Prisma.PtbaActivityWhereInput = {
    yearId: selected?.id ?? "",
    ...(q && {
      OR: [
        { code: { contains: q, mode: "insensitive" } },
        { name: { contains: q, mode: "insensitive" } },
        { description: { contains: q, mode: "insensitive" } },
      ],
    }),
    ...(axisFilter && { ptbaResult: { objective: { axisId: axisFilter } } }),
    ...(objectiveFilter && { ptbaResult: { objectiveId: objectiveFilter } }),
    ...(resultFilter && { ptbaResultId: resultFilter }),
    ...(directionFilter && { directionId: directionFilter }),
    ...(ownerFilter && { ownerId: ownerFilter }),
    ...(statusFilter in PTBA_ACTIVITY_STATUS_LABELS && { status: statusFilter as keyof typeof PTBA_ACTIVITY_STATUS_LABELS }),
    ...(quarterFilter && QUARTERS.some((x) => x.key === quarterFilter) ? { [quarterFilter]: true } : {}),
    ...(projectFilter && { projectLinks: { some: { projectId: projectFilter } } }),
  };

  const holdings = editable ? await inactiveHoldings() : [];
  const [activities, structure, directions, people, priorities, projects, plans] = await Promise.all([
    selected
      ? db.ptbaActivity.findMany({ where, include: activityInclude, orderBy: activityOrder })
      : Promise.resolve([]),
    selected ? loadStructure(selected.id) : Promise.resolve([]),
    db.direction.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.user.findMany({ where: { active: true, profile: { not: "EXTERNE" } }, orderBy: [{ lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }),
    db.refItem.findMany({ where: { kind: "PRIORITY", active: true }, orderBy: { sortOrder: "asc" } }),
    db.project.findMany({ where: visibleProjectsWhere(user), orderBy: { code: "asc" }, select: { id: true, code: true, name: true } }),
    db.strategicPlan.findMany({ orderBy: { startYear: "desc" } }),
  ]);

  const now = new Date();
  const totals = ptbaTotals(activities, now);
  const peopleOptions = people.map((p) => ({ id: p.id, label: `${p.lastName.toUpperCase()} ${p.firstName}` }));
  const resultOptions = selectableResults(structure).filter((r) => !structure.some((a) => a.unclassified && a.objectives.some((o) => o.results.some((x) => x.id === r.id))));
  const objectives = structure.flatMap((a) => a.objectives);
  const resultsList = objectives.flatMap((o) => o.results);
  const toClassify = structure.filter((a) => a.unclassified).flatMap((a) => a.objectives.flatMap((o) => o.results.flatMap((r) => r.activities))).length;
  const directionOptions = directions.map((d) => ({ id: d.id, label: d.name }));
  const priorityOptions = priorities.map((p) => ({ id: p.id, label: p.label }));

  return (
    <>
      <PageHeader
        title="PTBA"
        description="Plan de travail et budget annuel : activités rattachées aux résultats attendus de l’exercice et aux projets."
        actions={<Link href="/strategie" className="btn btn-secondary">Plan stratégique</Link>}
      />

      <PtbaNav years={years} selected={selected} view="tableau" />

      {editable && (
        <div className="mb-6 grid gap-4 lg:grid-cols-2">
          <details className="card p-5" open={years.length === 0}>
            <summary className="cursor-pointer list-none font-semibold text-brand-800">
              {years.length === 0 ? "Créer le premier exercice PTBA" : "+ Nouvel exercice PTBA"}
            </summary>
            <div className="mt-4">
              <YearForm plans={plans} submitLabel="Créer l’exercice" />
            </div>
          </details>
          {selected && (
            <details className="card p-5">
              <summary className="cursor-pointer list-none font-semibold text-brand-800">Exercice {selected.year} : paramètres et duplication</summary>
              <div className="mt-4 space-y-6">
                <YearForm year={selected} plans={plans} submitLabel="Enregistrer l’exercice" />
                <div className="border-t border-zinc-100 pt-4">
                  <h3 className="mb-1 text-sm font-semibold text-brand-800">Préparer l’exercice suivant à partir de celui-ci</h3>
                  <p className="mb-3 text-xs text-zinc-500">
                    Copie les axes, objectifs, résultats, IOV et activités (dates décalées, budget prévu repris). Ne sont pas
                    copiés : réalisations, dépenses, statuts d’exécution, liens projets, valeurs de référence et cibles des IOV.
                  </p>
                  <ActionForm action={duplicatePtbaYear.bind(null, selected.id)} submitLabel="Dupliquer la structure">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="label">Année *</label>
                        <input name="year" type="number" min="2000" max="2100" defaultValue={selected.year + 1} className="input" />
                      </div>
                      <div>
                        <label className="label">Intitulé *</label>
                        <input name="label" defaultValue={`PTBA ${selected.year + 1}`} className="input" />
                      </div>
                    </div>
                  </ActionForm>
                </div>
              </div>
            </details>
          )}
        </div>
      )}

      {!selected ? (
        <div className="card">
          <EmptyState>
            Aucun exercice PTBA. {editable ? "Créez-en un ci-dessus." : "La Direction doit en créer un."}
          </EmptyState>
        </div>
      ) : (
        <>
          <section className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {[
              ["Activités", totals.count, "text-brand-700"],
              ["Réalisées", totals.done, "text-emerald-600"],
              ["En retard", totals.late, totals.late ? "text-red-600" : "text-brand-700"],
              ["Suspendues", totals.suspended, totals.suspended ? "text-amber-600" : "text-brand-700"],
              ["Taux d’exécution", `${Math.round(totals.executionRate)} %`, "text-brand-700"],
            ].map(([label, value, tone]) => (
              <div key={label as string} className="card p-4">
                <p className="text-sm text-zinc-500">{label}</p>
                <p className={`mt-1 text-2xl font-bold ${tone}`}>{value}</p>
              </div>
            ))}
          </section>

          <section className="card mb-6 p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-brand-800">Budget consolidé de l’exercice</h2>
              <a href={`/api/export/ptba?exercice=${selected.id}`} className="btn btn-secondary px-3 py-1 text-sm">Exporter (Excel)</a>
            </div>
            <div className="grid gap-4 sm:grid-cols-4">
              {[
                ["Prévu", formatAmount(totals.budgetPlanned)],
                ["Engagé", formatAmount(totals.budgetCommitted)],
                ["Consommé", formatAmount(totals.budgetPaid)],
                ["Solde (prévu − consommé)", formatAmount(totals.budgetPlanned - totals.budgetPaid)],
              ].map(([label, value]) => (
                <div key={label}>
                  <p className="text-sm text-zinc-500">{label}</p>
                  <p className="text-lg font-bold text-brand-700">{value}</p>
                </div>
              ))}
            </div>
            <div className="mt-3">
              <p className="mb-1 text-xs text-zinc-500">Taux d’exécution budgétaire (consommé / prévu)</p>
              {totals.budgetRate === null ? (
                <p className="text-sm font-medium text-zinc-500">Non calculable : aucun budget prévu.</p>
              ) : (
                <ProgressBar value={totals.budgetRate} />
              )}
            </div>
            <p className="mt-2 text-xs text-zinc-500">
              Disponible après engagements : {formatAmount(totals.budgetPlanned - totals.budgetCommitted - totals.budgetPaid)}.{" "}
              Engagé et consommé additionnent les saisies directes des activités et la part des projets liés, au
              prorata de leur contribution.
            </p>
          </section>

          <form className="card mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
            <input type="hidden" name="exercice" value={selected.id} />
            <input name="q" defaultValue={q} placeholder="Rechercher (code, intitulé…)" className="input lg:col-span-2" />
            <select name="axe" defaultValue={axisFilter} className="input" aria-label="Axe">
              <option value="">Tous les axes</option>
              {structure.map((a) => (
                <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
              ))}
            </select>
            <select name="objectif" defaultValue={objectiveFilter} className="input" aria-label="Objectif">
              <option value="">Tous les objectifs</option>
              {objectives.map((o) => (
                <option key={o.id} value={o.id}>{o.code} — {o.name.slice(0, 70)}</option>
              ))}
            </select>
            <select name="resultat" defaultValue={resultFilter} className="input" aria-label="Résultat attendu">
              <option value="">Tous les résultats</option>
              {resultsList.map((r) => (
                <option key={r.id} value={r.id}>{r.code} — {r.statement.slice(0, 70)}</option>
              ))}
            </select>
            <select name="direction" defaultValue={directionFilter} className="input" aria-label="Direction">
              <option value="">Toutes les directions</option>
              {directions.map((d) => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
            <select name="responsable" defaultValue={ownerFilter} className="input" aria-label="Responsable">
              <option value="">Tous les responsables</option>
              {peopleOptions.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <select name="statut" defaultValue={statusFilter} className="input" aria-label="Statut">
              <option value="">Tous les statuts</option>
              {Object.entries(PTBA_ACTIVITY_STATUS_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
            <select name="trimestre" defaultValue={quarterFilter} className="input" aria-label="Trimestre">
              <option value="">Tous les trimestres</option>
              {QUARTERS.map((quarter) => (
                <option key={quarter.key} value={quarter.key}>{quarter.label}</option>
              ))}
            </select>
            <select name="projet" defaultValue={projectFilter} className="input" aria-label="Projet">
              <option value="">Tous les projets</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.code} — {p.name}</option>
              ))}
            </select>
            <button className="btn btn-secondary">Filtrer</button>
          </form>

          {holdings.length > 0 && (
            <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
              {holdings.length} compte(s) désactivé(s) tiennent encore des rôles, livrables ou préalables PTBA en cours.{" "}
              <Link href="/ptba/reaffectation" className="font-semibold underline">Réaffecter</Link>
            </p>
          )}

          {toClassify > 0 && (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              {toClassify} activité(s) reprise(s) sont à reclasser sous un résultat attendu (axe « À classer »).
            </p>
          )}

          {editable && selected.status !== "CLOS" && (
            <details className="card mb-6 p-5">
              <summary className="cursor-pointer list-none font-semibold text-brand-800">+ Ajouter une activité PTBA</summary>
              <div className="mt-4">
                <ActivityForm
                  action={saveActivity.bind(null, null)}
                  yearId={selected.id}
                  year={selected.year}
                  bounds={{ start: isoDate(selected.startDate) ?? `${selected.year}-01-01`, end: isoDate(selected.endDate) ?? `${selected.year}-12-31` }}
                  results={resultOptions}
                  people={peopleOptions}
                  directions={directionOptions}
                  priorities={priorityOptions}
                  submitLabel="Ajouter l’activité"
                  resetOnSuccess
                />
              </div>
            </details>
          )}

          <section className="card overflow-x-auto">
            {activities.length === 0 ? (
              <EmptyState>Aucune activité ne correspond à ces critères.</EmptyState>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Activité</th>
                    <th>Rattachement</th>
                    <th>Responsable</th>
                    <th>Trimestres</th>
                    <th>Échéance</th>
                    <th className="min-w-36">Avancement</th>
                    <th>Budget prévu</th>
                    <th>Engagé</th>
                    <th>Consommé</th>
                    <th>Statut</th>
                  </tr>
                </thead>
                <tbody>
                  {activities.map((activity) => {
                    const progress = computeActivityProgress(activity);
                    const budget = activityBudget(activity);
                    const late = isActivityLate(activity, now);
                    return (
                      <tr key={activity.id} className={late ? "bg-red-50/40" : undefined}>
                        <td>
                          <Link href={`/ptba/${activity.id}`} className="font-semibold text-brand-700 hover:underline">
                            {activity.name}
                          </Link>
                          <p className="font-mono text-xs text-zinc-400">{activity.code}</p>
                          {activityAtRisk(activity, now) && <Badge tone="red">Préalable bloquant</Badge>}
                        </td>
                        <td className="text-xs">
                          {activity.ptbaResult && !activity.ptbaResult.objective.axis.unclassified ? (
                            <span className="text-zinc-700" title={activity.ptbaResult.statement}>Résultat {activity.ptbaResult.code}</span>
                          ) : (
                            <span className="text-amber-600">À classer</span>
                          )}
                          {activity.projectLinks.length > 0 && (
                            <p className="text-zinc-400" title={activity.projectLinks.map((l) => `${l.project.code} (${Number(l.contribution)} %)`).join(", ")}>
                              {activity.projectLinks.map((l) => l.project.code).join(", ")}
                            </p>
                          )}
                        </td>
                        <td className="whitespace-nowrap">
                          {activity.owner ? displayName(activity.owner) : "—"}
                          {activity.owner && !activity.owner.active && <p className="text-[11px] text-red-600">compte désactivé</p>}
                        </td>
                        <td className="whitespace-nowrap text-xs">
                          {QUARTERS.filter((quarter) => activity[quarter.key]).map((quarter) => quarter.label).join(" ") || "—"}
                        </td>
                        <td className={`whitespace-nowrap ${late ? "font-semibold text-red-600" : ""}`}>
                          {formatDate(activity.endDate)}
                        </td>
                        <td>
                          <ProgressBar value={progress.value} />
                          <p className="text-[11px] text-zinc-400">{progress.source === "manuel" ? "saisi" : progress.source === "projets" ? "calculé" : "aucun projet"}</p>
                        </td>
                        <td className="whitespace-nowrap">{formatAmount(budget.planned)}</td>
                        <td className="whitespace-nowrap">{formatAmount(budget.committed)}</td>
                        <td className={`whitespace-nowrap ${budget.balance < 0 ? "font-semibold text-red-600" : ""}`}>
                          {formatAmount(budget.paid)}
                          <p className="text-[11px] text-zinc-400">
                            {budget.executionRate === null ? "non calculable" : `${Math.round(budget.executionRate)} %`}
                          </p>
                        </td>
                        <td>
                          <Badge tone={PTBA_ACTIVITY_STATUS_TONES[activity.status]}>
                            {PTBA_ACTIVITY_STATUS_LABELS[activity.status]}
                          </Badge>
                          {activity.priority && <RefBadge item={activity.priority} />}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>

          <p className="mt-4 text-xs text-zinc-500">
            L’avancement est calculé à partir des projets liés, au prorata de leur contribution, sauf si une valeur a
            été saisie manuellement. La liaison aux projets se fait depuis la fiche de l’activité ou depuis l’onglet
            Budget du projet ; un projet n’est jamais imputé à plus de 100 % sur un exercice.
          </p>
        </>
      )}
    </>
  );
}
