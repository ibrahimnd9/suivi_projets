import { notFound } from "next/navigation";
import Link from "next/link";
import { Download, Lock } from "lucide-react";
import { db } from "@/lib/db";
import { workItemOptions } from "@/lib/planning";
import { requireUser, displayName } from "@/lib/auth/session";
import { canEditProject } from "@/lib/auth/permissions";
import { getVisibleProject } from "@/lib/projects";
import {
  DELIVERABLE_STATUS_LABELS,
  DELIVERABLE_STATUS_TONES,
  availableDeliverableTransitions,
  deliverableBlockers,
  deliverableInclude,
  deliverableLocked,
  deliverableRoles,
} from "@/lib/deliverables";
import { COMMITTEE_PREFIX, activeTeams, committeeLabel, validatorChoiceValue } from "@/lib/teams";
import { ALLOWED_EXTENSION_LIST, MAX_FILE_SIZE } from "@/lib/storage";
import { Badge, EmptyState, formatDate, formatDateTime } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { FileField } from "@/components/file-field";
import { TransitionActions } from "@/components/transition-actions";
import { deleteDeliverable, saveDeliverable } from "@/app/(app)/projets/documents-actions";
import {
  changeDeliverableStatus,
  setDeliverableValidator,
  uploadDeliverableDocument,
} from "@/app/(app)/projets/deliverable-actions";

const asInputDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
type Option = { id: string; label: string };

function ValidatorSelect({ defaultValue, people, committees }: { defaultValue: string; people: Option[]; committees: Option[] }) {
  return (
    <select name="validatorId" defaultValue={defaultValue} className="input">
      <option value="">— Aucun validateur distinct</option>
      <optgroup label="Personnes">
        {people.map((p) => (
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
  );
}

function DeliverableFields({
  values,
  locked,
  people,
  committees,
  workItems,
  documents,
  diligences,
}: {
  values?: {
    name: string;
    description: string | null;
    ownerId: string | null;
    dueDate: Date | null;
    version: string | null;
    workItemId: string | null;
    documentId: string | null;
    diligenceId: string | null;
    validatorId: string | null;
    validatorTeamId: string | null;
    document: { title: string; version: number } | null;
  };
  locked?: boolean;
  people: Option[];
  committees: Option[];
  workItems: Option[];
  documents: Option[];
  diligences: Option[];
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2">
        <label className="label">Livrable *</label>
        <input name="name" defaultValue={values?.name} required className="input" />
      </div>
      <div className="sm:col-span-2">
        <label className="label">Description</label>
        <input name="description" defaultValue={values?.description ?? ""} className="input" />
      </div>
      <div>
        <label className="label">Responsable</label>
        <select name="ownerId" defaultValue={values?.ownerId ?? ""} className="input">
          <option value="">—</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>{p.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label">Validateur</label>
        {locked ? (
          <>
            <input type="hidden" name="validatorId" value={values ? validatorChoiceValue(values) : ""} />
            <p className="input flex items-center gap-1 bg-zinc-50 text-zinc-500"><Lock className="size-3.5" /> Figé (livrable soumis ou validé)</p>
          </>
        ) : (
          <ValidatorSelect defaultValue={values ? validatorChoiceValue(values) : ""} people={people} committees={committees} />
        )}
      </div>
      <div>
        <label className="label">Date prévue</label>
        <input name="dueDate" type="date" defaultValue={asInputDate(values?.dueDate ?? null)} className="input" />
      </div>
      <div>
        <label className="label">Version (libellé)</label>
        <input name="version" defaultValue={values?.version ?? ""} placeholder="v1.0" className="input" />
      </div>
      <div>
        <label className="label">Produit par (planning)</label>
        <select name="workItemId" defaultValue={values?.workItemId ?? ""} className="input">
          <option value="">—</option>
          {workItems.map((w) => (
            <option key={w.id} value={w.id}>{w.label}</option>
          ))}
        </select>
      </div>
      <div>
        <label className="label">Attendu par la diligence</label>
        <select name="diligenceId" defaultValue={values?.diligenceId ?? ""} className="input">
          <option value="">—</option>
          {diligences.map((d) => (
            <option key={d.id} value={d.id}>{d.label}</option>
          ))}
        </select>
        <p className="mt-1 text-xs text-zinc-500">La diligence ne pourra être soumise qu’une fois ce livrable validé.</p>
      </div>
      <div className="sm:col-span-2">
        <label className="label">Document associé</label>
        {locked ? (
          <>
            <input type="hidden" name="documentId" value={values?.documentId ?? ""} />
            <p className="input flex items-center gap-1 bg-zinc-50 text-zinc-500">
              <Lock className="size-3.5" /> {values?.document ? `${values.document.title} (v${values.document.version})` : "—"}
            </p>
          </>
        ) : (
          <select name="documentId" defaultValue={values?.documentId ?? ""} className="input">
            <option value="">—</option>
            {documents.map((d) => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </select>
        )}
      </div>
    </div>
  );
}

export default async function ProjectDeliverablesPage({ params }: PageProps<"/projets/[id]/livrables">) {
  const user = await requireUser();
  const { id } = await params;
  const project = await getVisibleProject(id, user);
  if (!project) notFound();
  const editable = canEditProject(user, project);

  const [deliverables, workItems, documents, diligences, committeeTeams] = await Promise.all([
    db.deliverable.findMany({ where: { projectId: id }, include: deliverableInclude, orderBy: [{ dueDate: "asc" }, { name: "asc" }] }),
    workItemOptions(id),
    db.document.findMany({ where: { projectId: id, next: null, deliverable: null }, orderBy: { createdAt: "desc" } }),
    db.diligence.findMany({
      where: { projectId: id, status: { code: { notIn: ["VALIDEE", "CLOTUREE", "ANNULEE"] } } },
      orderBy: { title: "asc" },
      select: { id: true, title: true },
    }),
    editable ? activeTeams("COMITE") : [],
  ]);

  const now = new Date();
  // Les externes n’interviennent que sur les diligences : ils ne sont pas proposés ici (SF-02).
  const people = project.members
    .filter((m) => m.user.profile !== "EXTERNE")
    .map((m) => ({ id: m.userId, label: displayName(m.user) }));
  const committees = committeeTeams.map((t) => ({ id: t.id, label: committeeLabel(t.name) }));
  const workItemChoices = workItems.map((w) => ({ id: w.id, label: w.label }));
  const freeDocuments = documents.map((d) => ({ id: d.id, label: `${d.title} (v${d.version})` }));
  const diligenceChoices = diligences.map((d) => ({ id: d.id, label: d.title }));
  const isLate = (d: (typeof deliverables)[number]) =>
    !!d.dueDate && d.dueDate < now && ["PREVU", "EN_COURS", "A_CORRIGER"].includes(d.status);
  const count = (...statuses: string[]) => deliverables.filter((d) => statuses.includes(d.status)).length;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-4">
        {[
          ["Livrables", deliverables.length, "text-brand-700"],
          ["En attente de validation", count("LIVRE"), count("LIVRE") ? "text-amber-600" : "text-brand-700"],
          ["Validés", count("VALIDE"), "text-emerald-600"],
          ["En retard", deliverables.filter(isLate).length, deliverables.filter(isLate).length ? "text-red-600" : "text-brand-700"],
        ].map(([label, value, tone]) => (
          <div key={label as string} className="card p-4">
            <p className="text-sm text-zinc-500">{label}</p>
            <p className={`mt-1 text-2xl font-bold ${tone}`}>{value}</p>
          </div>
        ))}
      </div>

      {editable && (
        <details className="card p-5">
          <summary className="cursor-pointer list-none font-semibold text-brand-800">+ Ajouter un livrable</summary>
          <div className="mt-4">
            <ActionForm action={saveDeliverable.bind(null, project.id, null)} submitLabel="Ajouter" resetOnSuccess>
              <DeliverableFields
                people={people}
                committees={committees}
                workItems={workItemChoices}
                documents={freeDocuments}
                diligences={diligenceChoices}
              />
            </ActionForm>
          </div>
        </details>
      )}

      {deliverables.length === 0 ? (
        <section className="card">
          <EmptyState>Aucun livrable défini pour ce projet.</EmptyState>
        </section>
      ) : (
        <div className="space-y-4">
          {deliverables.map((deliverable) => {
            const roles = deliverableRoles(user, deliverable, project);
            const transitions = availableDeliverableTransitions(user, deliverable, project);
            const locked = deliverableLocked(deliverable.status);
            const blockers = ["PREVU", "EN_COURS", "A_CORRIGER"].includes(deliverable.status) ? deliverableBlockers(deliverable) : [];
            const canUpload = (roles.responsable || roles.lead) && !locked && deliverable.status !== "ANNULE";
            const ownDocuments = deliverable.documentId
              ? [{ id: deliverable.documentId, label: `${deliverable.document!.title} (v${deliverable.document!.version})` }, ...freeDocuments]
              : freeDocuments;
            return (
              <section
                key={deliverable.id}
                id={`livrable-${deliverable.id}`}
                data-id={deliverable.id}
                className={`card scroll-mt-6 p-5 ${isLate(deliverable) ? "ring-1 ring-red-200" : ""}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-brand-800">
                      {deliverable.name}
                      {locked && <Lock className="ml-1.5 inline size-3.5 text-zinc-400" aria-label="Verrouillé" />}
                    </h3>
                    {deliverable.description && <p className="text-sm text-zinc-600">{deliverable.description}</p>}
                    <p className="mt-1 text-xs text-zinc-500">
                      Responsable : {deliverable.owner ? displayName(deliverable.owner) : "—"} · Validateur :{" "}
                      {deliverable.validator
                        ? displayName(deliverable.validator)
                        : deliverable.validatorTeam
                          ? committeeLabel(deliverable.validatorTeam.name)
                          : "chef de projet ou responsable habilité"}
                      {" · "}Prévu : <span className={isLate(deliverable) ? "font-semibold text-red-600" : ""}>{formatDate(deliverable.dueDate)}</span>
                      {deliverable.actualDate && ` · Livré : ${formatDate(deliverable.actualDate)}`}
                      {deliverable.version && ` · ${deliverable.version}`}
                    </p>
                    {(deliverable.workItem || deliverable.diligence) && (
                      <p className="text-xs text-zinc-400">
                        {deliverable.workItem && `Produit par : ${deliverable.workItem.name}`}
                        {deliverable.workItem && deliverable.diligence && " · "}
                        {deliverable.diligence && (
                          <>
                            Attendu par la diligence{" "}
                            <Link href={`/projets/${project.id}/diligences/${deliverable.diligence.id}`} className="text-brand-600 hover:underline">
                              {deliverable.diligence.title}
                            </Link>
                          </>
                        )}
                      </p>
                    )}
                  </div>
                  <div className="text-right">
                    <Badge tone={DELIVERABLE_STATUS_TONES[deliverable.status]}>{DELIVERABLE_STATUS_LABELS[deliverable.status]}</Badge>
                    <p className="mt-1 text-xs text-zinc-500">
                      {deliverable.status === "LIVRE" && deliverable.submittedAt && `Soumis le ${formatDateTime(deliverable.submittedAt)}`}
                      {deliverable.status === "VALIDE" &&
                        deliverable.validatedAt &&
                        `Validé le ${formatDateTime(deliverable.validatedAt)}${deliverable.validatedBy ? ` par ${displayName(deliverable.validatedBy)}` : ""}`}
                    </p>
                  </div>
                </div>

                {deliverable.reviewComment && (
                  <p className="mt-3 rounded-lg bg-orange-50 p-2 text-sm text-orange-900">
                    <span className="font-semibold">Motif :</span> {deliverable.reviewComment}
                  </p>
                )}

                <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1fr]">
                  <div className="text-sm">
                    <p className="mb-1 font-medium text-zinc-700">Document</p>
                    {deliverable.document ? (
                      <a href={`/api/documents/${deliverable.document.id}`} className="text-brand-600 hover:underline">
                        <Download className="mr-1 inline size-3.5" />
                        {deliverable.document.title} — version {deliverable.document.version} ({deliverable.document.fileName})
                      </a>
                    ) : (
                      <p className="text-zinc-500">Aucun document déposé.</p>
                    )}
                    {canUpload && (
                      <details className="mt-2">
                        <summary className="cursor-pointer list-none text-sm font-semibold text-brand-700">
                          {deliverable.document ? "+ Déposer une nouvelle version" : "+ Déposer le document"}
                        </summary>
                        <div className="mt-2">
                          <ActionForm action={uploadDeliverableDocument.bind(null, deliverable.id)} submitLabel="Déposer" resetOnSuccess>
                            <FileField required maxBytes={MAX_FILE_SIZE} extensions={ALLOWED_EXTENSION_LIST} />
                            <input name="note" className="input" placeholder="Note de version (facultative)" />
                          </ActionForm>
                        </div>
                      </details>
                    )}
                  </div>
                  <div className="text-sm">
                    {transitions.length > 0 && (
                      <>
                        <p className="mb-1 font-medium text-zinc-700">Actions</p>
                        <TransitionActions action={changeDeliverableStatus.bind(null, deliverable.id)} transitions={transitions} />
                      </>
                    )}
                    {blockers.length > 0 && (roles.responsable || roles.lead) && (
                      <div className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
                        <p className="font-semibold">Soumission impossible en l’état :</p>
                        <ul className="list-disc pl-4">
                          {blockers.map((b) => (
                            <li key={b}>{b}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>

                {editable && (
                  <div className="mt-4 flex flex-wrap items-start gap-3 border-t border-zinc-100 pt-3">
                    {!locked && (
                      <details>
                        <summary className="cursor-pointer list-none text-xs font-semibold text-brand-700">Validateur</summary>
                        <div className="mt-2 w-[min(28rem,80vw)]">
                          <ActionForm action={setDeliverableValidator.bind(null, deliverable.id)} submitLabel="Enregistrer">
                            <ValidatorSelect
                              defaultValue={validatorChoiceValue(deliverable)}
                              people={people.filter((p) => p.id !== deliverable.ownerId)}
                              committees={committees}
                            />
                          </ActionForm>
                        </div>
                      </details>
                    )}
                    <details className="relative">
                      <summary className="cursor-pointer list-none text-xs font-semibold text-brand-700">Modifier</summary>
                      <div className="absolute z-10 mt-2 w-[min(40rem,85vw)] space-y-4 rounded-xl border border-zinc-200 bg-white p-4 text-left shadow-lg">
                        <ActionForm action={saveDeliverable.bind(null, project.id, deliverable.id)}>
                          <DeliverableFields
                            values={deliverable}
                            locked={locked}
                            people={people}
                            committees={committees}
                            workItems={workItemChoices}
                            documents={ownDocuments}
                            diligences={
                              deliverable.diligence && !diligenceChoices.some((d) => d.id === deliverable.diligence!.id)
                                ? [{ id: deliverable.diligence.id, label: deliverable.diligence.title }, ...diligenceChoices]
                                : diligenceChoices
                            }
                          />
                        </ActionForm>
                        {!locked && (
                          <form action={deleteDeliverable.bind(null, project.id, deliverable.id)} className="border-t border-zinc-100 pt-3">
                            <SubmitButton className="btn btn-danger" pendingLabel="…" confirm={`Supprimer « ${deliverable.name} » ?`}>
                              Supprimer
                            </SubmitButton>
                          </form>
                        )}
                      </div>
                    </details>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      <p className="text-xs text-zinc-500">
        Circuit : le responsable dépose le document et soumet ; le validateur valide ou retourne avec un motif. Un livrable soumis ou
        validé est verrouillé : document et validateur ne changent plus sans réouverture motivée par le chef de projet.
      </p>
    </div>
  );
}
