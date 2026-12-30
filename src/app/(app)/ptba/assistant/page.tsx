import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser, displayName } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { activityAtRisk, defaultPtbaYear, plannedBudget } from "@/lib/ptba";
import { loadStructure, reviewStructure, selectableResults, structureLocked, type Structure } from "@/lib/ptba-structure";
import { EmptyState, PageHeader, formatAmount } from "@/components/ui";
import { ActivityForm } from "../activity-form";
import { saveActivity } from "../actions";
import { NodeForm, PtbaNav, YearForm } from "../structure-forms";

export const metadata: Metadata = { title: "PTBA — assistant de construction" };

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

type StepState = "fait" | "en-cours" | "a-faire" | "facultatif";

const STEPS = [
  "Exercice",
  "Axes",
  "Objectifs",
  "Résultats",
  "IOV",
  "Activités",
  "Exécution",
  "Projets",
  "Revue",
] as const;

/** État de chaque étape, déduit des données : rien n'est déclaré « fait » à la main. */
function stepStates(structure: Structure, year: { startDate: Date | null; endDate: Date | null }): StepState[] {
  const axes = structure.filter((a) => a.active && !a.unclassified);
  const objectives = axes.flatMap((a) => a.objectives.filter((o) => o.active));
  const results = objectives.flatMap((o) => o.results.filter((r) => r.active));
  const activities = structure.flatMap((a) => a.objectives.flatMap((o) => o.results.flatMap((r) => r.activities)));
  const every = <T,>(items: T[], ok: (item: T) => boolean): StepState =>
    items.length === 0 ? "a-faire" : items.every(ok) ? "fait" : items.some(ok) ? "en-cours" : "a-faire";
  const issues = reviewStructure(structure, year);
  return [
    year.startDate && year.endDate ? "fait" : "a-faire",
    axes.length > 0 ? "fait" : "a-faire",
    every(axes, (a) => a.objectives.some((o) => o.active)),
    every(objectives, (o) => o.results.some((r) => r.active)),
    every(results, (r) => r.indicators.some((i) => i.active)),
    every(results, (r) => r.activities.length > 0),
    every(activities, (a) => plannedBudget(a) > 0),
    activities.some((a) => a.projectLinks.length > 0) ? "fait" : "facultatif",
    activities.length === 0 ? "a-faire" : issues.some((i) => i.level === "bloquant") ? "en-cours" : "fait",
  ];
}

const STATE_STYLE: Record<StepState, string> = {
  fait: "bg-emerald-600 text-white",
  "en-cours": "bg-amber-500 text-white",
  "a-faire": "bg-zinc-200 text-zinc-600",
  facultatif: "bg-zinc-100 text-zinc-500 ring-1 ring-zinc-300",
};
const STATE_LABEL: Record<StepState, string> = { fait: "terminée", "en-cours": "en cours", "a-faire": "à compléter", facultatif: "facultative" };

export default async function PtbaAssistantPage({ searchParams }: PageProps<"/ptba/assistant">) {
  const user = await requireUser();
  const sp = await searchParams;
  const years = await db.ptbaYear.findMany({ orderBy: { year: "desc" } });
  const selected = years.find((y) => y.id === str(sp.exercice)) ?? (await defaultPtbaYear());
  if (!selected) {
    return (
      <>
        <PageHeader title="PTBA — assistant de construction" />
        <div className="card"><EmptyState>Aucun exercice PTBA. Créez-en un depuis la page PTBA.</EmptyState></div>
      </>
    );
  }

  const editable = can(user.profile, "ptba.manage") && !structureLocked(selected.status);
  const [structure, people, priorities, directions, plans] = await Promise.all([
    loadStructure(selected.id),
    db.user.findMany({ where: { active: true, profile: { not: "EXTERNE" } }, orderBy: [{ lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }),
    db.refItem.findMany({ where: { kind: "PRIORITY", active: true }, orderBy: { sortOrder: "asc" } }),
    db.direction.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
    db.strategicPlan.findMany({ orderBy: { startYear: "desc" } }),
  ]);
  const peopleOptions = people.map((p) => ({ id: p.id, label: `${p.lastName.toUpperCase()} ${p.firstName}` }));
  const priorityOptions = priorities.map((p) => ({ id: p.id, label: p.label }));

  const states = stepStates(structure, selected);
  const firstOpen = states.findIndex((s) => s === "a-faire" || s === "en-cours");
  const requested = Number(str(sp.etape));
  const step = requested >= 1 && requested <= 9 ? requested : firstOpen >= 0 ? firstOpen + 1 : 9;
  const done = states.filter((s) => s === "fait").length;
  const href = (n: number, extra = "") => `/ptba/assistant?exercice=${selected.id}&etape=${n}${extra}`;

  const axes = structure.filter((a) => !a.unclassified);
  const activeAxes = axes.filter((a) => a.active);
  const objectives = activeAxes.flatMap((a) => a.objectives.filter((o) => o.active));
  const results = objectives.flatMap((o) => o.results.filter((r) => r.active));
  const activities = axes.flatMap((a) => a.objectives.flatMap((o) => o.results.flatMap((r) => r.activities)));
  const parentFilter = str(sp.parent);

  return (
    <>
      <PageHeader
        title="PTBA — assistant de construction"
        description="Construisez l’exercice pas à pas, du niveau stratégique au niveau opérationnel. Chaque élément est enregistré dès sa saisie."
      />
      <PtbaNav years={years} selected={selected} view="assistant" />

      <section className="card mb-6 p-4">
        <div className="mb-3 flex items-center justify-between text-sm">
          <span className="font-semibold text-brand-800">Progression : {done} étape(s) sur 9 terminée(s)</span>
          <span className="text-xs text-zinc-500">Vert : terminée · orange : en cours · gris : à compléter</span>
        </div>
        <div className="mb-3 h-2 overflow-hidden rounded-full bg-zinc-100">
          <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(done / 9) * 100}%` }} />
        </div>
        <ol className="grid gap-2 sm:grid-cols-3 lg:grid-cols-9">
          {STEPS.map((label, i) => (
            <li key={label}>
              <Link
                href={href(i + 1)}
                className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${step === i + 1 ? "bg-brand-50 font-semibold text-brand-800 ring-1 ring-brand-300" : "text-zinc-700 hover:bg-zinc-50"}`}
                title={`Étape ${i + 1} : ${STATE_LABEL[states[i]]}`}
              >
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${STATE_STYLE[states[i]]}`}>{i + 1}</span>
                {label}
              </Link>
            </li>
          ))}
        </ol>
      </section>

      <section className="card p-6">
        <h2 className="mb-1 text-lg font-semibold text-brand-800">Étape {step} — {STEPS[step - 1]}</h2>
        <p className="mb-4 text-xs text-zinc-500">État : {STATE_LABEL[states[step - 1]]}</p>

        {step === 1 && (
          <>
            <p className="mb-4 text-sm text-zinc-600">Année, intitulé et dates de référence de l’exercice. Les activités devront s’inscrire dans ces dates.</p>
            {editable ? <YearForm year={selected} plans={plans} submitLabel="Enregistrer l’exercice" /> : <p className="text-sm">{selected.label}</p>}
          </>
        )}

        {step === 2 && (
          <>
            <p className="mb-4 text-sm text-zinc-600">Les grandes orientations stratégiques de l’exercice. Le code (1, 2, 3…) suit l’ordre des axes.</p>
            <LevelList parentFilter={parentFilter} groups={[{ id: "axes", title: selected.label, items: axes.map((a) => ({ id: a.id, code: a.code, label: a.name, detail: `${a.objectives.length} objectif(s)${a.active ? "" : " · inactif"}` })) }]} />
            {editable && (
              <div className="mt-5 border-t border-zinc-100 pt-4">
                <h3 className="mb-3 text-sm font-semibold text-brand-800">Ajouter un axe</h3>
                <NodeForm level="axe" parentId={selected.id} submitLabel="Ajouter l’axe" />
              </div>
            )}
          </>
        )}

        {step === 3 && (
          <>
            <p className="mb-4 text-sm text-zinc-600">Chaque objectif se rattache à un axe. Un objectif ne peut pas exister sans axe parent.</p>
            <LevelList parentFilter={parentFilter} groups={activeAxes.map((a) => ({ id: a.id, title: `${a.code}. ${a.name}`, items: a.objectives.map((o) => ({ id: o.id, code: o.code, label: o.name, detail: `${o.results.length} résultat(s)` })) }))} />
            {editable && activeAxes.length > 0 && (
              <div className="mt-5 border-t border-zinc-100 pt-4">
                <h3 className="mb-3 text-sm font-semibold text-brand-800">Ajouter un objectif</h3>
                <NodeForm level="objectif" parents={activeAxes.map((a) => ({ id: a.id, label: `${a.code}. ${a.name}` }))} priorities={priorityOptions} submitLabel="Ajouter l’objectif" />
              </div>
            )}
          </>
        )}

        {step === 4 && (
          <>
            <p className="mb-4 text-sm text-zinc-600">Formulez chaque résultat comme une situation vérifiable, et non comme une liste d’activités.</p>
            <LevelList parentFilter={parentFilter} groups={objectives.map((o) => ({ id: o.id, title: `${o.code} ${o.name}`, items: o.results.map((r) => ({ id: r.id, code: r.code, label: r.statement, detail: `${r.indicators.length} IOV · ${r.activities.length} activité(s)` })) }))} />
            {editable && objectives.length > 0 && (
              <div className="mt-5 border-t border-zinc-100 pt-4">
                <h3 className="mb-3 text-sm font-semibold text-brand-800">Ajouter un résultat attendu</h3>
                <NodeForm level="resultat" parents={objectives.map((o) => ({ id: o.id, label: `${o.code} ${o.name}` }))} submitLabel="Ajouter le résultat" />
              </div>
            )}
          </>
        )}

        {step === 5 && (
          <>
            <p className="mb-4 text-sm text-zinc-600">
              Un ou plusieurs indicateurs par résultat : définition, unité, référence et cible. Une valeur inconnue reste vide : elle
              apparaîtra « non renseignée », jamais inventée.
            </p>
            <LevelList parentFilter={parentFilter} groups={results.map((r) => ({ id: r.id, title: `${r.code} ${r.statement}`, items: r.indicators.map((i) => ({ id: i.id, code: i.code, label: i.name, detail: `${i.unit ?? ""} · cible ${i.target === null ? "non renseignée" : Number(i.target).toLocaleString("fr-FR")}` })) }))} />
            {editable && results.length > 0 && (
              <div className="mt-5 border-t border-zinc-100 pt-4">
                <h3 className="mb-3 text-sm font-semibold text-brand-800">Ajouter un IOV</h3>
                <NodeForm level="iov" parents={results.map((r) => ({ id: r.id, label: `${r.code} ${r.statement.slice(0, 90)}` }))} people={peopleOptions} submitLabel="Ajouter l’IOV" />
              </div>
            )}
          </>
        )}

        {step === 6 && (
          <>
            <p className="mb-4 text-sm text-zinc-600">
              Les actions concrètes qui contribuent à chaque résultat. Intitulé, rattachement, direction pilote, responsable
              principal et période sont obligatoires.
            </p>
            <LevelList parentFilter={parentFilter} groups={results.map((r) => ({ id: r.id, title: `${r.code} ${r.statement}`, items: r.activities.map((a) => ({ id: a.id, code: a.code, label: a.name, detail: a.owner ? displayName(a.owner) : "" })) }))} />
            {editable && results.length > 0 && (
              <div className="mt-5 border-t border-zinc-100 pt-4">
                <h3 className="mb-3 text-sm font-semibold text-brand-800">Ajouter une activité</h3>
                <ActivityForm
                  action={saveActivity.bind(null, null)}
                  yearId={selected.id}
                  year={selected.year}
                  bounds={{ start: isoDate(selected.startDate) ?? `${selected.year}-01-01`, end: isoDate(selected.endDate) ?? `${selected.year}-12-31` }}
                  defaultResultId={str(sp.resultat) || undefined}
                  results={selectableResults(axes)}
                  people={peopleOptions}
                  directions={directions.map((d) => ({ id: d.id, label: d.name }))}
                  priorities={priorityOptions}
                  submitLabel="Ajouter l’activité"
                  resetOnSuccess
                />
              </div>
            )}
          </>
        )}

        {step === 7 && (
          <>
            <p className="mb-4 text-sm text-zinc-600">
              Pour chaque activité, depuis sa fiche : rôles (secondaire, superviseur, validateur, participants), livrables
              attendus, préalables et budget prévu par nature.
            </p>
            <ExecutionTable activities={activities} />
          </>
        )}

        {step === 8 && (
          <>
            <p className="mb-4 text-sm text-zinc-600">
              Associez les projets du portefeuille qui contribuent aux activités, depuis la fiche de chaque activité. Cette étape est
              facultative : une activité peut n’avoir aucun projet.
            </p>
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead><tr><th>Activité</th><th>Projets liés</th><th /></tr></thead>
                <tbody>
                  {activities.map((a) => (
                    <tr key={a.id}>
                      <td><span className="mr-2 font-mono text-xs text-brand-700">{a.code}</span>{a.name}</td>
                      <td>{a.projectLinks.length}</td>
                      <td><Link href={`/ptba/${a.id}`} className="text-xs text-brand-700 hover:underline">Associer un projet</Link></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {step === 9 && <Review structure={structure} year={selected} />}

        <div className="mt-6 flex justify-between border-t border-zinc-100 pt-4">
          {step > 1 ? <Link href={href(step - 1)} className="btn btn-secondary">← {STEPS[step - 2]}</Link> : <span />}
          {step < 9 ? <Link href={href(step + 1)} className="btn btn-primary">{STEPS[step]} →</Link> : <Link href={`/ptba/structure?exercice=${selected.id}`} className="btn btn-primary">Voir l’arborescence</Link>}
        </div>
      </section>
    </>
  );
}

/** Liste d'un niveau, groupée par parent. */
function LevelList({
  groups,
  parentFilter,
}: {
  groups: { id: string; title: string; items: { id: string; code: string; label: string; detail?: string }[] }[];
  parentFilter: string;
}) {
  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <div key={group.id} className={`rounded-lg border p-3 ${parentFilter === group.id ? "border-brand-300 bg-brand-50/40" : "border-zinc-200"}`}>
          <p className="mb-1 text-sm font-semibold text-brand-800">{group.title}</p>
          {group.items.length === 0 ? (
            <p className="text-xs text-amber-700">Aucun élément pour l’instant.</p>
          ) : (
            <ul className="space-y-1 text-sm">
              {group.items.map((item) => (
                <li key={item.id}>
                  <span className="mr-2 font-mono text-xs font-semibold text-brand-700">{item.code}</span>
                  {item.label}
                  {item.detail && <span className="ml-2 text-xs text-zinc-400">{item.detail}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  
  );
}

function ExecutionTable({ activities }: { activities: Structure[number]["objectives"][number]["results"][number]["activities"] }) {
  if (activities.length === 0) return <EmptyState>Aucune activité.</EmptyState>;
  return (
    <div className="overflow-x-auto">
      <table className="data-table">
        <thead><tr><th>Activité</th><th>Responsable</th><th>Livrables</th><th>Préalables</th><th>Budget prévu</th><th /></tr></thead>
        <tbody>
          {activities.map((a) => {
            const budget = plannedBudget(a);
            return (
              <tr key={a.id}>
                <td><span className="mr-2 font-mono text-xs text-brand-700">{a.code}</span>{a.name}</td>
                <td>{a.owner ? displayName(a.owner) : <span className="text-amber-700">à désigner</span>}</td>
                <td className={a._count.deliverables > 0 ? "" : "text-amber-700"}>{a._count.deliverables || "aucun"}</td>
                <td>
                  {a.prerequisites.length || "—"}
                  {activityAtRisk(a) && <span className="ml-1 text-xs text-red-600">risque</span>}
                </td>
                <td className={budget > 0 ? "" : "text-amber-700"}>{budget > 0 ? formatAmount(budget) : "non renseigné"}</td>
                <td><Link href={`/ptba/${a.id}`} className="text-xs text-brand-700 hover:underline">Compléter</Link></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Review({ structure, year }: { structure: Structure; year: { startDate: Date | null; endDate: Date | null } }) {
  const issues = reviewStructure(structure, year);
  const blocking = issues.filter((i) => i.level === "bloquant");
  const warnings = issues.filter((i) => i.level === "attention");
  return (
    <>
      <p className="mb-4 text-sm text-zinc-600">
        Contrôle des champs obligatoires et des incohérences avant soumission. La soumission à validation (Suivi-évaluation →
        DGA → DG) arrive avec le lot P5.
      </p>
      {issues.length === 0 ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">Aucune incohérence détectée : la structure est complète.</p>
      ) : (
        <div className="space-y-4">
          {[["Points bloquants", blocking, "border-red-200 bg-red-50 text-red-800"], ["Points d’attention", warnings, "border-amber-200 bg-amber-50 text-amber-900"]].map(
            ([title, list, tone]) =>
              (list as typeof issues).length > 0 && (
                <div key={title as string} className={`rounded-lg border px-4 py-3 text-sm ${tone}`}>
                  <p className="mb-1 font-semibold">{title as string} ({(list as typeof issues).length})</p>
                  <ul className="list-disc space-y-0.5 pl-5">
                    {(list as typeof issues).map((issue, i) => (
                      <li key={i}>{issue.href ? <Link href={issue.href} className="underline">{issue.message}</Link> : issue.message}</li>
                    ))}
                  </ul>
                </div>
              ),
          )}
        </div>
      )}
    </>
  );
}
