import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { db } from "@/lib/db";
import { requireUser, displayName } from "@/lib/auth/session";
import { can } from "@/lib/auth/permissions";
import { computeActivityProgress, defaultPtbaYear } from "@/lib/ptba";
import { codesFrozen, loadStructure, structureLocked, type StructureLevel } from "@/lib/ptba-structure";
import { KPI_FREQUENCY_LABELS } from "@/lib/monitoring";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Badge, EmptyState, PageHeader, ProgressBar, RefBadge } from "@/components/ui";
import { NodeForm, PtbaNav, type NodeValues } from "../structure-forms";
import { deleteStructureNode, moveStructureNode, toggleStructureNode } from "../structure-actions";

export const metadata: Metadata = { title: "PTBA — arborescence" };

const str = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const dec = (v: { toString(): string } | null) => (v === null ? "" : String(v));
const fmt = (v: { toString(): string } | null) => (v === null ? "non renseignée" : Number(v).toLocaleString("fr-FR"));

type Option = { id: string; label: string };

/** Boutons d'un élément : modifier, ajouter un enfant, monter/descendre, (dés)activer, supprimer. */
function NodeTools({
  level,
  id,
  active,
  index,
  count,
  frozen,
  edit,
  add,
}: {
  level: StructureLevel | "activite";
  id: string;
  active?: boolean;
  index: number;
  count: number;
  frozen: boolean;
  edit?: ReactNode;
  add?: { label: string; form: ReactNode }[];
}) {
  const small = "btn btn-secondary px-2 py-0.5 text-xs";
  return (
    <div className="flex flex-wrap items-center gap-1">
      {!frozen && index > 0 && (
        <form action={moveStructureNode.bind(null, level, id, "up")}>
          <SubmitButton className={small} pendingLabel="…">↑<span className="sr-only"> Monter</span></SubmitButton>
        </form>
      )}
      {!frozen && index < count - 1 && (
        <form action={moveStructureNode.bind(null, level, id, "down")}>
          <SubmitButton className={small} pendingLabel="…">↓<span className="sr-only"> Descendre</span></SubmitButton>
        </form>
      )}
      {(add ?? []).map((a) => (
        <details key={a.label} className="relative">
          <summary className={`${small} cursor-pointer list-none`}>+ {a.label}</summary>
          <div className="absolute right-0 z-20 mt-1 w-[min(36rem,85vw)] rounded-xl border border-zinc-200 bg-white p-4 shadow-lg">
            {a.form}
          </div>
        </details>
      ))}
      {edit && (
        <details className="relative">
          <summary className={`${small} cursor-pointer list-none`}>Modifier</summary>
          <div className="absolute right-0 z-20 mt-1 w-[min(36rem,85vw)] rounded-xl border border-zinc-200 bg-white p-4 shadow-lg">
            {edit}
            {level !== "activite" && (
              <div className="mt-4 flex flex-wrap items-start gap-3 border-t border-zinc-100 pt-3">
                <form action={toggleStructureNode.bind(null, level, id)}>
                  <SubmitButton className={small} pendingLabel="…">{active ? "Désactiver" : "Réactiver"}</SubmitButton>
                </form>
                <ActionForm action={deleteStructureNode.bind(null, level, id)} submitLabel="Supprimer" className="space-y-1">
                  <span className="sr-only">Supprimer cet élément</span>
                </ActionForm>
              </div>
            )}
          </div>
        </details>
      )}
    </div>
  );
}

function Row({ code, title, children, muted, tools }: { code: string; title: ReactNode; children?: ReactNode; muted?: boolean; tools?: ReactNode }) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-2 py-1.5 ${muted ? "opacity-60" : ""}`}>
      <div className="min-w-0 flex-1">
        <span className="mr-2 font-mono text-xs font-semibold text-brand-700">{code}</span>
        <span className="text-sm text-zinc-800">{title}</span>
        {children}
      </div>
      {tools}
    </div>
  );
}

export default async function PtbaStructurePage({ searchParams }: PageProps<"/ptba/structure">) {
  const user = await requireUser();
  const sp = await searchParams;
  const years = await db.ptbaYear.findMany({ orderBy: { year: "desc" } });
  const selected = years.find((y) => y.id === str(sp.exercice)) ?? (await defaultPtbaYear());

  if (!selected) {
    return (
      <>
        <PageHeader title="PTBA — arborescence" />
        <div className="card"><EmptyState>Aucun exercice PTBA. Créez-en un depuis la page PTBA.</EmptyState></div>
      </>
    );
  }

  const editable = can(user.profile, "ptba.manage") && !structureLocked(selected.status);
  const frozen = codesFrozen(selected.status);
  const collapsed = str(sp.vue) === "replie";
  const [structure, people, priorities] = await Promise.all([
    loadStructure(selected.id),
    db.user.findMany({ where: { active: true, profile: { not: "EXTERNE" } }, orderBy: [{ lastName: "asc" }], select: { id: true, firstName: true, lastName: true } }),
    db.refItem.findMany({ where: { kind: "PRIORITY", active: true }, orderBy: { sortOrder: "asc" } }),
  ]);
  const peopleOptions: Option[] = people.map((p) => ({ id: p.id, label: `${p.lastName.toUpperCase()} ${p.firstName}` }));
  const priorityOptions: Option[] = priorities.map((p) => ({ id: p.id, label: p.label }));

  const counts = {
    axes: structure.filter((a) => !a.unclassified).length,
    objectives: structure.flatMap((a) => a.objectives).length,
    results: structure.flatMap((a) => a.objectives.flatMap((o) => o.results)).length,
    indicators: structure.flatMap((a) => a.objectives.flatMap((o) => o.results.flatMap((r) => r.indicators))).length,
    activities: structure.flatMap((a) => a.objectives.flatMap((o) => o.results.flatMap((r) => r.activities))).length,
  };
  const toClassify = structure
    .filter((a) => a.unclassified)
    .flatMap((a) => a.objectives.flatMap((o) => o.results.flatMap((r) => r.activities)));
  const assistant = `/ptba/assistant?exercice=${selected.id}`;

  return (
    <>
      <PageHeader
        title="PTBA — arborescence"
        description="Axe → Objectif → Résultat attendu → IOV → Activité. Les codes sont attribués automatiquement selon la position."
        actions={<Link href="/strategie" className="btn btn-secondary">Plan stratégique</Link>}
      />
      <PtbaNav years={years} selected={selected} view="structure" />

      <section className="mb-4 grid gap-3 sm:grid-cols-5">
        {[
          ["Axes", counts.axes],
          ["Objectifs", counts.objectives],
          ["Résultats", counts.results],
          ["IOV", counts.indicators],
          ["Activités", counts.activities],
        ].map(([label, value]) => (
          <div key={label as string} className="card p-3">
            <p className="text-xs text-zinc-500">{label}</p>
            <p className="text-xl font-bold text-brand-700">{value}</p>
          </div>
        ))}
      </section>

      {toClassify.length > 0 && (
        <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {toClassify.length} activité(s) reprise(s) de l’ancien PTBA n’étaient rattachées à aucun résultat attendu. Ouvrez
          chacune d’elles dans l’axe « À classer » et choisissez son résultat : elle prendra alors le code correspondant.
        </p>
      )}
      <p className="mb-4 text-xs text-zinc-500">
        {frozen
          ? "Exercice approuvé : les codes sont figés. Un nouvel élément prend le rang suivant ; l’ordre ne se modifie plus."
          : "Exercice en préparation : les codes sont recalculés à chaque ajout, suppression ou changement d’ordre."}{" "}
        <Link href={`/ptba/structure?exercice=${selected.id}${collapsed ? "" : "&vue=replie"}`} className="text-brand-700 hover:underline">
          {collapsed ? "Tout déplier" : "Replier jusqu’aux axes"}
        </Link>
      </p>

      {editable && (
        <details className="card mb-4 p-4" open={structure.length === 0}>
          <summary className="cursor-pointer list-none font-semibold text-brand-800">+ Ajouter un axe stratégique</summary>
          <div className="mt-3">
            <NodeForm level="axe" parentId={selected.id} submitLabel="Ajouter l’axe" />
          </div>
        </details>
      )}

      {structure.length === 0 ? (
        <div className="card">
          <EmptyState>
            Aucun axe pour cet exercice. Ajoutez-en un ci-dessus, ou suivez l’<Link href={assistant} className="text-brand-700 hover:underline">assistant de construction</Link>.
          </EmptyState>
        </div>
      ) : (
        <div className="space-y-3">
          {structure.map((axis, ai) => (
            <section key={axis.id} className={`card p-4 ${axis.unclassified ? "border-amber-300" : ""}`}>
              <div>
                <Row
                  code={axis.code}
                  muted={!axis.active}
                  title={<span className="font-semibold text-brand-800">{axis.name}</span>}
                  tools={editable && !axis.unclassified && (
                    <NodeTools
                      level="axe" id={axis.id} active={axis.active} index={ai} count={structure.length} frozen={frozen}
                      add={[{ label: "Objectif", form: <NodeForm level="objectif" parentId={axis.id} priorities={priorityOptions} submitLabel="Ajouter l’objectif" /> }]}
                      edit={<NodeForm level="axe" id={axis.id} parentId={selected.id} values={axis as unknown as NodeValues} submitLabel="Enregistrer" />}
                    />
                  )}
                >
                  {!axis.active && <Badge>Inactif</Badge>}
                  {axis.legacyCode && <span className="ml-2 text-[11px] text-zinc-400">ancien code {axis.legacyCode}</span>}
                </Row>
              </div>

              {!collapsed && <div className="mt-2 space-y-2 border-l-2 border-brand-100 pl-4">
                {axis.objectives.length === 0 && <p className="text-xs text-zinc-400">Aucun objectif.</p>}
                {axis.objectives.map((objective, oi) => (
                  <div key={objective.id}>
                    <div>
                      <Row
                        code={objective.code}
                        muted={!objective.active}
                        title={<span className="font-medium">{objective.name}</span>}
                        tools={editable && !axis.unclassified && (
                          <NodeTools
                            level="objectif" id={objective.id} active={objective.active} index={oi} count={axis.objectives.length} frozen={frozen}
                            add={[{ label: "Résultat", form: <NodeForm level="resultat" parentId={objective.id} submitLabel="Ajouter le résultat" /> }]}
                            edit={<NodeForm level="objectif" id={objective.id} parentId={axis.id} values={objective as unknown as NodeValues} priorities={priorityOptions} submitLabel="Enregistrer" />}
                          />
                        )}
                      >
                        {objective.priority && <span className="ml-2"><RefBadge item={objective.priority} /></span>}
                        {!objective.active && <Badge>Inactif</Badge>}
                      </Row>
                    </div>

                    <div className="space-y-2 border-l-2 border-zinc-100 pl-4">
                      {objective.results.length === 0 && <p className="text-xs text-zinc-400">Aucun résultat attendu.</p>}
                      {objective.results.map((result, ri) => (
                        <div key={result.id} className="rounded-lg bg-zinc-50/70 px-3 py-1">
                          <Row
                            code={result.code}
                            muted={!result.active}
                            title={result.statement}
                            tools={editable && !axis.unclassified && (
                              <NodeTools
                                level="resultat" id={result.id} active={result.active} index={ri} count={objective.results.length} frozen={frozen}
                                add={[{ label: "IOV", form: <NodeForm level="iov" parentId={result.id} people={peopleOptions} submitLabel="Ajouter l’IOV" /> }]}
                                edit={<NodeForm level="resultat" id={result.id} parentId={objective.id} values={result as unknown as NodeValues} submitLabel="Enregistrer" />}
                              />
                            )}
                          >
                            {!result.active && <Badge>Inactif</Badge>}
                            {result.legacyCode && <span className="ml-2 text-[11px] text-zinc-400">ancien code {result.legacyCode}</span>}
                          </Row>

                          {result.indicators.map((indicator, ii) => (
                            <div key={indicator.id} className="ml-4 border-l border-dashed border-zinc-200 pl-3">
                              <Row
                                code={indicator.code}
                                muted={!indicator.active}
                                title={indicator.name}
                                tools={editable && (
                                  <NodeTools
                                    level="iov" id={indicator.id} active={indicator.active} index={ii} count={result.indicators.length} frozen={frozen}
                                    edit={
                                      <NodeForm
                                        level="iov" id={indicator.id} parentId={result.id} people={peopleOptions} submitLabel="Enregistrer"
                                        values={{ ...indicator, baseline: dec(indicator.baseline), target: dec(indicator.target) } as unknown as NodeValues}
                                      />
                                    }
                                  />
                                )}
                              >
                                <p className="text-xs text-zinc-500">
                                  {indicator.unit && `${indicator.unit} · `}référence {fmt(indicator.baseline)} → cible {fmt(indicator.target)} ·{" "}
                                  {indicator.direction === "BAISSE" ? "baisse recherchée" : "hausse recherchée"} · {KPI_FREQUENCY_LABELS[indicator.frequency].toLowerCase()}
                                  {indicator.owner && ` · ${displayName(indicator.owner)}`}
                                </p>
                              </Row>
                            </div>
                          ))}

                          {result.activities.map((activity, ci) => {
                            const progress = computeActivityProgress(activity);
                            return (
                              <div key={activity.id} className="ml-4 border-l-2 border-brand-200 pl-3">
                                <Row
                                  code={activity.code}
                                  title={<Link href={`/ptba/${activity.id}`} className="text-brand-700 hover:underline">{activity.name}</Link>}
                                  tools={
                                    <div className="flex items-center gap-2">
                                      <div className="w-28"><ProgressBar value={progress.value} /></div>
                                      {editable && !axis.unclassified && (
                                        <NodeTools level="activite" id={activity.id} index={ci} count={result.activities.length} frozen={frozen} />
                                      )}
                                    </div>
                                  }
                                >
                                  <p className="text-xs text-zinc-500">
                                    {activity.owner ? displayName(activity.owner) : "Responsable à désigner"}
                                    {activity.direction && ` · ${activity.direction.name}`}
                                    {activity.legacyCode && ` · ancien code ${activity.legacyCode}`}
                                  </p>
                                </Row>
                              </div>
                            );
                          })}
                          {editable && result.active && !axis.unclassified && (
                            <Link href={`${assistant}&etape=6&resultat=${result.id}`} className="ml-4 text-xs text-brand-700 hover:underline">
                              + Ajouter une activité à {result.code}
                            </Link>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
