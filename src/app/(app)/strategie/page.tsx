import type { Metadata } from "next";
import Link from "next/link";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { EmptyState, PageHeader } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { savePlan } from "./actions";

export const metadata: Metadata = { title: "Référentiel stratégique" };

export default async function StrategyPage({ searchParams }: PageProps<"/strategie">) {
  const user = await requireUser();
  const editable = can(user.profile, "strategy.manage");
  const sp = await searchParams;

  const [plans] = await Promise.all([
    db.strategicPlan.findMany({
      orderBy: { startYear: "desc" },
      include: {
        _count: { select: { ptbaYears: true } },
        ptbaYears: { orderBy: { year: "desc" }, include: { _count: { select: { axes: true, activities: true } } } },
        axes: {
          orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
          include: {
            objectives: {
              orderBy: [{ sortOrder: "asc" }, { code: "asc" }],
              include: { results: { orderBy: [{ sortOrder: "asc" }, { code: "asc" }] } },
            },
          },
        },
      },
    }),
  ]);

  const currentPlan = plans.find((p) => p.id === sp.plan) ?? plans[0];
  const axes = currentPlan?.axes ?? [];
  const objectives = axes.flatMap((a) => a.objectives);
  const results = objectives.flatMap((o) => o.results);

  return (
    <>
      <PageHeader
        title="Référentiel stratégique"
        description="Plan stratégique pluriannuel : vision, mission, orientations. La chaîne de résultats se construit dans chaque exercice PTBA."
        actions={
          <Link href="/ptba" className="btn btn-secondary">Aller au PTBA</Link>
        }
      />

      {plans.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm">
          {plans.map((plan) => (
            <Link
              key={plan.id}
              href={`/strategie?plan=${plan.id}`}
              className={`rounded-lg px-3 py-1.5 ${
                plan.id === currentPlan?.id ? "bg-brand-100 font-semibold text-brand-800" : "text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              {plan.code} ({plan.startYear}-{plan.endYear})
            </Link>
          ))}
        </div>
      )}

      {editable && (
        <details className="card mb-6 p-5" open={plans.length === 0}>
          <summary className="cursor-pointer list-none font-semibold text-brand-800">
            {plans.length === 0 ? "Créer le plan stratégique" : "+ Nouveau plan stratégique"}
          </summary>
          <div className="mt-4">
            <ActionForm action={savePlan.bind(null, null)} submitLabel="Créer" resetOnSuccess>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label">Code *</label>
                  <input name="code" required placeholder="PSD-2026-2030" className="input uppercase" />
                </div>
                <div>
                  <label className="label">Intitulé *</label>
                  <input name="name" required placeholder="Plan stratégique de développement" className="input" />
                </div>
                <div>
                  <label className="label">Année de début *</label>
                  <input name="startYear" type="number" min="2000" max="2100" defaultValue={new Date().getFullYear()} className="input" />
                </div>
                <div>
                  <label className="label">Année de fin *</label>
                  <input name="endYear" type="number" min="2000" max="2100" defaultValue={new Date().getFullYear() + 4} className="input" />
                </div>
                <div className="sm:col-span-2">
                  <label className="label">Vision</label>
                  <textarea name="vision" rows={2} className="input" />
                </div>
                <div className="sm:col-span-2">
                  <label className="label">Mission</label>
                  <textarea name="mission" rows={2} className="input" />
                </div>
                <div className="sm:col-span-2">
                  <label className="label">Orientations stratégiques</label>
                  <textarea name="orientations" rows={2} className="input" />
                </div>
              </div>
            </ActionForm>
          </div>
        </details>
      )}

      {!currentPlan ? (
        <div className="card">
          <EmptyState>
            Aucun plan stratégique. {editable ? "Créez-en un ci-dessus pour démarrer la chaîne de résultats." : "Contactez la Direction."}
          </EmptyState>
        </div>
      ) : (
        <>
          <section className="card mb-6 p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs text-zinc-400">{currentPlan.code}</p>
                <h2 className="text-xl font-bold text-brand-800">{currentPlan.name}</h2>
                <p className="text-sm text-zinc-500">
                  Période {currentPlan.startYear}-{currentPlan.endYear} · {currentPlan._count.ptbaYears} exercice(s) PTBA rattaché(s)
                </p>
              </div>
              {editable && (
                <details className="relative">
                  <summary className="btn btn-secondary cursor-pointer list-none px-2 py-1 text-xs">Modifier</summary>
                  <div className="absolute right-0 z-10 mt-2 w-[min(40rem,85vw)] rounded-xl border border-zinc-200 bg-white p-4 shadow-lg">
                    <ActionForm action={savePlan.bind(null, currentPlan.id)}>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="label">Code *</label>
                          <input name="code" defaultValue={currentPlan.code} required className="input uppercase" />
                        </div>
                        <div>
                          <label className="label">Intitulé *</label>
                          <input name="name" defaultValue={currentPlan.name} required className="input" />
                        </div>
                        <div>
                          <label className="label">Année de début *</label>
                          <input name="startYear" type="number" defaultValue={currentPlan.startYear} className="input" />
                        </div>
                        <div>
                          <label className="label">Année de fin *</label>
                          <input name="endYear" type="number" defaultValue={currentPlan.endYear} className="input" />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="label">Vision</label>
                          <textarea name="vision" rows={2} defaultValue={currentPlan.vision ?? ""} className="input" />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="label">Mission</label>
                          <textarea name="mission" rows={2} defaultValue={currentPlan.mission ?? ""} className="input" />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="label">Orientations stratégiques</label>
                          <textarea name="orientations" rows={2} defaultValue={currentPlan.orientations ?? ""} className="input" />
                        </div>
                      </div>
                    </ActionForm>
                  </div>
                </details>
              )}
            </div>
            {(currentPlan.vision || currentPlan.mission || currentPlan.orientations) && (
              <dl className="mt-4 space-y-2 text-sm">
                {currentPlan.vision && (
                  <div><dt className="font-medium text-zinc-700">Vision</dt><dd className="whitespace-pre-line text-zinc-600">{currentPlan.vision}</dd></div>
                )}
                {currentPlan.mission && (
                  <div><dt className="font-medium text-zinc-700">Mission</dt><dd className="whitespace-pre-line text-zinc-600">{currentPlan.mission}</dd></div>
                )}
                {currentPlan.orientations && (
                  <div><dt className="font-medium text-zinc-700">Orientations</dt><dd className="whitespace-pre-line text-zinc-600">{currentPlan.orientations}</dd></div>
                )}
              </dl>
            )}
          </section>

          <section className="card mb-6 p-5">
            <h3 className="mb-1 font-semibold text-brand-800">Exercices PTBA rattachés</h3>
            <p className="mb-3 text-xs text-zinc-500">
              Depuis la refonte du PTBA, les axes, objectifs, résultats attendus et IOV se construisent dans chaque exercice PTBA.
            </p>
            {currentPlan.ptbaYears.length === 0 ? (
              <p className="text-sm text-zinc-500">Aucun exercice rattaché à ce plan.</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {currentPlan.ptbaYears.map((year) => (
                  <li key={year.id} className="flex flex-wrap items-center gap-3">
                    <span className="font-medium text-zinc-800">{year.label}</span>
                    <span className="text-xs text-zinc-500">{year._count.axes} axe(s) · {year._count.activities} activité(s)</span>
                    <Link href={`/ptba/structure?exercice=${year.id}`} className="text-xs text-brand-700 hover:underline">Arborescence</Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {axes.length > 0 && (
            <details className="card p-5">
              <summary className="cursor-pointer list-none font-semibold text-zinc-700">
                Archive : ancienne chaîne de résultats ({axes.length} axe(s), {objectives.length} objectif(s), {results.length} résultat(s)) — lecture seule
              </summary>
              <p className="mt-2 text-xs text-zinc-500">
                Cette chaîne a été reprise dans les exercices PTBA (ancien code conservé sur chaque élément repris). Elle n’est plus modifiable.
              </p>
              <div className="mt-3 space-y-3 text-sm">
                {axes.map((axis) => (
                  <div key={axis.id}>
                    <p className="font-semibold text-zinc-800"><span className="mr-2 font-mono text-xs text-zinc-500">{axis.code}</span>{axis.name}</p>
                    <ul className="ml-4 mt-1 space-y-1 border-l border-zinc-200 pl-3">
                      {axis.objectives.map((objective) => (
                        <li key={objective.id}>
                          <span className="mr-2 font-mono text-xs text-zinc-500">{objective.code}</span>{objective.name}
                          <ul className="ml-4 mt-0.5 space-y-0.5 text-xs text-zinc-600">
                            {objective.results.map((result) => (
                              <li key={result.id}><span className="mr-2 font-mono text-zinc-400">{result.code}</span>{result.description}</li>
                            ))}
                          </ul>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </>
  );
}
