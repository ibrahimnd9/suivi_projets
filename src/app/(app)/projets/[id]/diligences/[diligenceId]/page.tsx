import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { COMMITTEE_PREFIX, activeTeams, committeeLabel, committeeValidators, validatorChoiceValue } from "@/lib/teams";
import { recordAccessDenied, requireUser, displayName } from "@/lib/auth/session";
import { isExternal } from "@/lib/auth/permissions";
import { isInvolved } from "@/lib/external";
import { getVisibleProject } from "@/lib/projects";
import {
  availableTransitions,
  canUpdateDiligence,
  contributionsFrozen,
  diligenceInclude,
  diligenceRoles,
  isLate,
  needsValidator,
  submissionBlockers,
  weightTotal,
} from "@/lib/diligences";
import { DELIVERABLE_STATUS_LABELS, DELIVERABLE_STATUS_TONES } from "@/lib/deliverable-labels";
import { ALLOWED_EXTENSION_LIST, MAX_FILE_SIZE, formatFileSize } from "@/lib/storage";
import { auditAction } from "@/lib/audit-labels";
import { Badge, EmptyState, PageHeader, ProgressBar, RefBadge, formatDate, formatDateTime } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { FileField } from "@/components/file-field";
import {
  decideDeadline,
  declareDelay,
  assignTeam,
  deleteContribution,
  requestDeadline,
  saveContribution,
  setContributionWeight,
  setValidator,
  updateContribution,
  uploadProof,
} from "@/app/(app)/projets/diligence-actions";
import { StatusActions } from "./status-actions";

const asInputDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

export async function generateMetadata({ params }: PageProps<"/projets/[id]/diligences/[diligenceId]">) {
  const { diligenceId } = await params;
  const diligence = await db.diligence.findUnique({ where: { id: diligenceId }, select: { title: true } });
  return { title: diligence?.title ?? "Diligence" };
}

export default async function DiligencePage({ params }: PageProps<"/projets/[id]/diligences/[diligenceId]">) {
  const user = await requireUser({ allowExternal: true });
  const { id, diligenceId } = await params;
  const project = await getVisibleProject(id, user);
  if (!project) notFound();

  const diligence = await db.diligence.findUnique({ where: { id: diligenceId }, include: diligenceInclude });
  if (!diligence || diligence.projectId !== id) notFound();
  // Un externe n'ouvre que les diligences où il intervient (SF-02).
  if (isExternal(user) && !isInvolved(user.id, diligence)) {
    await recordAccessDenied(user, "Diligence hors du périmètre de l’utilisateur externe");
    notFound();
  }

  const roles = diligenceRoles(user, diligence, project);
  const editable = canUpdateDiligence(user, diligence, project);
  const transitions = availableTransitions(user, diligence, project);
  const blockers = submissionBlockers(diligence);
  const now = new Date();
  const late = isLate(diligence, now);
  const total = weightTotal(diligence.contributions);
  const pendingRequest = diligence.deadlineRequests.find((r) => r.status === "EN_ATTENTE");
  const mine = diligence.contributions.find((c) => c.userId === user.id);
  const closed = ["VALIDEE", "CLOTUREE", "ANNULEE"].includes(diligence.status.code);
  // Contributions figées pendant l'examen du validateur et après clôture.
  const frozen = contributionsFrozen(diligence.status.code);
  const manages = (roles.responsable || roles.lead) && !frozen;

  const history = await db.auditLog.findMany({
    where: { entity: "Diligence", entityId: diligenceId },
    orderBy: { createdAt: "desc" },
    take: 15,
  });

  const people = project.members.map((m) => ({
    id: m.userId,
    label: m.user.profile === "EXTERNE" ? `${displayName(m.user)} (externe)` : displayName(m.user),
    external: m.user.profile === "EXTERNE",
  }));
  for (const extra of [project.lead, project.owner, diligence.owner]) {
    if (extra && !people.some((p) => p.id === extra.id)) {
      people.push({ id: extra.id, label: displayName(extra), external: extra.profile === "EXTERNE" });
    }
  }
  const committees = roles.lead ? await activeTeams("COMITE") : [];
  const teams = manages ? (await activeTeams()).filter((t) => t.kind === "EQUIPE") : [];
  const assignable = people.filter((p) => !diligence.contributions.some((c) => c.userId === p.id));

  return (
    <>
      <PageHeader
        title={diligence.title}
        description={`${project.code} — ${project.name}`}
        actions={
          <Link href={`/projets/${project.id}/diligences`} className="btn btn-secondary">
            Retour aux diligences
          </Link>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-2 text-sm">
        <RefBadge item={diligence.status} />
        {diligence.priority && <RefBadge item={diligence.priority} />}
        {late && <Badge tone="red">En retard</Badge>}
        {diligence.suspendedAt && <Badge tone="amber">Suspendue</Badge>}
        {/* L'onglet Incidents est fermé aux externes : le lien ne leur est pas montré. */}
        {diligence.incident && !isExternal(user) && (
          <Link href={`/projets/${project.id}/incidents?tous=1#incident-${diligence.incident.id}`} className="hover:underline">
            <Badge tone="red">Action corrective de {diligence.incident.code}</Badge>
          </Link>
        )}
        <span className="text-zinc-500">
          Échéance : {formatDate(diligence.dueDate)}
          {diligence.owner && ` · Responsable principal : ${displayName(diligence.owner)}`}
          {diligence.validator && ` · Validateur : ${displayName(diligence.validator)}`}
          {diligence.validatorTeam && ` · Validation collégiale : ${committeeLabel(diligence.validatorTeam.name)}`}
        </span>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <section className="card p-6">
            <h2 className="mb-3 font-semibold text-brand-800">Avancement consolidé</h2>
            <ProgressBar value={Number(diligence.progress)} />
            <p className="mt-2 text-sm text-zinc-600">
              Calculé à partir des contributions pondérées ; il ne se saisit pas directement.
              {total !== 100 && diligence.contributions.length > 0 && (
                <span className="font-medium text-amber-700"> Pondérations réparties : {total} % sur 100 %.</span>
              )}
            </p>
            {diligence.description && <p className="mt-3 text-sm whitespace-pre-line text-zinc-700">{diligence.description}</p>}
            {diligence.reviewComment && (
              <p className="mt-3 rounded-lg bg-orange-50 p-3 text-sm text-orange-900">
                <span className="font-semibold">Retour du validateur :</span> {diligence.reviewComment}
              </p>
            )}
            {diligence.delayReason && (
              <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                <span className="font-semibold">Retard déclaré :</span> {diligence.delayReason}
                {diligence.expectedDate && ` — date prévisionnelle annoncée : ${formatDate(diligence.expectedDate)}`}.
                Cette déclaration ne vaut pas accord sur un nouveau délai.
              </p>
            )}
            {diligence.suspensionReason && (
              <p className="mt-3 rounded-lg bg-zinc-100 p-3 text-sm text-zinc-700">
                <span className="font-semibold">Suspension :</span> {diligence.suspensionReason}
              </p>
            )}
          </section>

          <section className="card p-6">
            <h2 className="mb-1 font-semibold text-brand-800">Contributions ({diligence.contributions.length})</h2>
            <p className="mb-4 text-sm text-zinc-500">
              Chaque intervenant met à jour sa propre contribution. Le responsable principal répartit les pondérations.
            </p>
            {diligence.contributions.length === 0 ? (
              <EmptyState>Aucune contribution répartie.</EmptyState>
            ) : (
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Intervenant</th>
                    <th>Part</th>
                    <th>Échéance</th>
                    <th>Avancement</th>
                    <th>Dernier point</th>
                    {manages && <th />}
                  </tr>
                </thead>
                <tbody>
                  {diligence.contributions.map((contribution) => (
                    <tr key={contribution.id}>
                      <td>
                        <span className="font-medium">{displayName(contribution.user)}</span>
                        {contribution.description && <p className="text-xs text-zinc-500">{contribution.description}</p>}
                        {!contribution.required && <span className="text-xs text-zinc-400">facultative</span>}
                      </td>
                      <td className="whitespace-nowrap">
                        {manages ? (
                          <ActionForm
                            action={setContributionWeight.bind(null, diligence.id, contribution.id)}
                            submitLabel="OK"
                            className="flex items-center gap-2"
                          >
                            <input
                              name="weight"
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              defaultValue={Number(contribution.weight)}
                              aria-label={`Part de ${displayName(contribution.user)} (%)`}
                              className="input w-20 px-2 py-1"
                            />
                          </ActionForm>
                        ) : (
                          `${Number(contribution.weight)} %`
                        )}
                      </td>
                      <td className="whitespace-nowrap">{formatDate(contribution.dueDate)}</td>
                      <td className="w-40">
                        <ProgressBar value={Number(contribution.progress)} />
                      </td>
                      <td className="text-xs text-zinc-600">{contribution.comment ?? "—"}</td>
                      {manages && (
                        <td className="text-right">
                          <form action={deleteContribution.bind(null, diligence.id, contribution.id)}>
                            <SubmitButton
                              className="btn btn-secondary px-2 py-1 text-xs"
                              pendingLabel="…"
                              confirm={`Retirer la contribution de ${displayName(contribution.user)} ?`}
                            >
                              Retirer
                            </SubmitButton>
                          </form>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {mine && !frozen && (
              <div className="mt-5 rounded-xl border border-brand-100 bg-brand-50/40 p-4">
                <h3 className="mb-3 text-sm font-semibold text-brand-800">Ma contribution</h3>
                <ActionForm
                  action={updateContribution.bind(null, diligence.id, mine.id)}
                  submitLabel="Enregistrer mon avancement"
                >
                  <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                    <div>
                      <label className="label">Avancement (%)</label>
                      <input
                        name="progress"
                        type="number"
                        min="0"
                        max="100"
                        step="1"
                        defaultValue={Number(mine.progress)}
                        className="input"
                      />
                    </div>
                    <div>
                      <label className="label">Point de situation, difficulté rencontrée</label>
                      <input name="comment" defaultValue={mine.comment ?? ""} className="input" />
                    </div>
                  </div>
                </ActionForm>
              </div>
            )}

            {manages && assignable.length > 0 && (
              <details className="mt-5">
                <summary className="cursor-pointer list-none text-sm font-semibold text-brand-700">
                  + Confier une contribution
                </summary>
                <div className="mt-3">
                  <ActionForm action={saveContribution.bind(null, diligence.id)} submitLabel="Confier" resetOnSuccess>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="label">Intervenant *</label>
                        <select name="userId" required className="input">
                          {assignable.map((p) => (
                            <option key={p.id} value={p.id}>{p.label}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="label">Pondération (%) *</label>
                        <input name="weight" type="number" min="0" max="100" defaultValue={Math.max(0, 100 - total)} className="input" />
                      </div>
                      <div>
                        <label className="label">Échéance de la contribution</label>
                        <input name="dueDate" type="date" className="input" />
                      </div>
                      <div>
                        <label className="label">Part de travail attendue</label>
                        <input name="description" className="input" />
                      </div>
                      <label className="flex items-center gap-2 text-sm text-zinc-700 sm:col-span-2">
                        <input type="checkbox" name="required" defaultChecked className="accent-brand-600" />
                        Contribution obligatoire : son achèvement conditionne la soumission
                      </label>
                    </div>
                  </ActionForm>
                </div>
              </details>
            )}

            {manages && teams.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer list-none text-sm font-semibold text-brand-700">
                  + Confier à une équipe
                </summary>
                <div className="mt-3">
                  <ActionForm action={assignTeam.bind(null, diligence.id)} submitLabel="Confier à l’équipe" resetOnSuccess>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="label">Équipe *</label>
                        <select name="teamId" required className="input">
                          {teams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.members.length} membre{t.members.length > 1 ? "s" : ""})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="label">Répartition des parts</label>
                        <select name="mode" defaultValue={total >= 100 ? "egal" : "reste"} className="input">
                          <option value="reste">Partager le reste non attribué ({Math.max(0, Math.round((100 - total) * 100) / 100)} %)</option>
                          <option value="egal">Parts égales entre tous les intervenants</option>
                        </select>
                      </div>
                    </div>
                    <p className="text-xs text-zinc-500">
                      Les membres actifs qui ne contribuent pas encore sont ajoutés. Un externe doit faire partie de l’équipe du projet.
                    </p>
                  </ActionForm>
                </div>
              </details>
            )}
          </section>

          {diligence.requiredDeliverables.length > 0 && (
            <section className="card p-6">
              <h2 className="mb-1 font-semibold text-brand-800">Livrables attendus ({diligence.requiredDeliverables.length})</h2>
              <p className="mb-3 text-sm text-zinc-500">La diligence ne peut être soumise qu’une fois chacun validé (ou annulé).</p>
              <ul className="space-y-2 text-sm">
                {diligence.requiredDeliverables.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-50 py-1">
                    {isExternal(user) ? (
                      <span className="font-medium">{d.name}</span>
                    ) : (
                      <Link href={`/projets/${project.id}/livrables#livrable-${d.id}`} className="font-medium text-brand-700 hover:underline">
                        {d.name}
                      </Link>
                    )}
                    <Badge tone={DELIVERABLE_STATUS_TONES[d.status]}>{DELIVERABLE_STATUS_LABELS[d.status]}</Badge>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="card p-6">
            <h2 className="mb-1 font-semibold text-brand-800">Pièces justificatives ({diligence.documents.length})</h2>
            <p className="mb-4 text-sm text-zinc-500">
              Formats acceptés : {ALLOWED_EXTENSION_LIST.join(", ")}. Taille maximale :{" "}
              {Math.round(MAX_FILE_SIZE / 1024 / 1024)} Mo.
            </p>
            {diligence.documents.length === 0 ? (
              <EmptyState>Aucune pièce déposée.</EmptyState>
            ) : (
              <ul className="space-y-2 text-sm">
                {diligence.documents.map((document) => (
                  <li key={document.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-50 py-2">
                    <a href={`/api/documents/${document.id}`} className="font-medium text-brand-700 hover:underline">
                      {document.title}
                    </a>
                    <span className="text-xs text-zinc-500">
                      {document.fileName} · {formatFileSize(document.size)} ·{" "}
                      {document.uploadedBy ? displayName(document.uploadedBy) : "—"} · {formatDate(document.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {editable && (
              <details className="mt-4">
                <summary className="cursor-pointer list-none text-sm font-semibold text-brand-700">
                  + Déposer une pièce justificative
                </summary>
                <div className="mt-3">
                  <ProofForm diligenceId={diligence.id} />
                </div>
              </details>
            )}
          </section>

          <section className="card p-6">
            <h2 className="mb-1 font-semibold text-brand-800">Échéance et reports</h2>
            <p className="mb-4 text-sm text-zinc-500">
              Le responsable principal demande un report ; le chef de projet approuve ou rejette.
            </p>
            {diligence.deadlineRequests.length === 0 ? (
              <EmptyState>Aucune demande de report.</EmptyState>
            ) : (
              <ul className="space-y-3 text-sm">
                {diligence.deadlineRequests.map((request) => (
                  <li key={request.id} className="border-l-2 border-brand-200 pl-3">
                    <p>
                      <span className="font-medium">{formatDate(request.requestedDate)}</span> demandée par{" "}
                      {request.requestedBy ? displayName(request.requestedBy) : "—"} —{" "}
                      <Badge tone={request.status === "APPROUVEE" ? "green" : request.status === "REJETEE" ? "red" : "amber"}>
                        {request.status === "EN_ATTENTE" ? "En attente" : request.status === "APPROUVEE" ? "Approuvée" : "Rejetée"}
                      </Badge>
                    </p>
                    <p className="text-xs text-zinc-600">{request.reason}</p>
                    {request.decidedAt && (
                      <p className="text-xs text-zinc-500">
                        Décision de {request.decidedBy ? displayName(request.decidedBy) : "—"} le{" "}
                        {formatDate(request.decidedAt)}
                        {request.decisionComment && ` — ${request.decisionComment}`}
                      </p>
                    )}
                    {request.status === "EN_ATTENTE" && roles.lead && (
                      <div className="mt-2">
                        <ActionForm
                          action={decideDeadline.bind(null, diligence.id, request.id)}
                          submitLabel="Enregistrer la décision"
                        >
                          <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                            <div>
                              <label className="label">Décision</label>
                              <select name="decision" className="input">
                                <option value="approuver">Approuver</option>
                                <option value="rejeter">Rejeter</option>
                              </select>
                            </div>
                            <div>
                              <label className="label">Motif</label>
                              <input name="decisionComment" className="input" />
                            </div>
                          </div>
                        </ActionForm>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {(roles.responsable || roles.lead) && !pendingRequest && !closed && (
              <details className="mt-4">
                <summary className="cursor-pointer list-none text-sm font-semibold text-brand-700">
                  + Demander un report d’échéance
                </summary>
                <div className="mt-3">
                  <ActionForm action={requestDeadline.bind(null, diligence.id)} submitLabel="Transmettre la demande" resetOnSuccess>
                    <div className="grid gap-3 sm:grid-cols-[12rem_1fr]">
                      <div>
                        <label className="label">Nouvelle échéance *</label>
                        <input name="requestedDate" type="date" required defaultValue={asInputDate(diligence.dueDate)} className="input" />
                      </div>
                      <div>
                        <label className="label">Justification *</label>
                        <input name="reason" required className="input" />
                      </div>
                    </div>
                  </ActionForm>
                </div>
              </details>
            )}
          </section>
        </div>

        <div className="space-y-6">
          <section className="card p-6">
            <h2 className="mb-3 font-semibold text-brand-800">Actions</h2>
            {transitions.length === 0 ? (
              <p className="text-sm text-zinc-500">Aucune action ouverte à votre profil sur ce statut.</p>
            ) : (
              <StatusActions diligenceId={diligence.id} transitions={transitions} />
            )}
            {blockers.length > 0 && (roles.responsable || roles.lead) && (
              <div className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                <p className="font-semibold">Soumission impossible en l’état :</p>
                <ul className="mt-1 list-disc pl-4">
                  {blockers.map((blocker) => (
                    <li key={blocker}>{blocker}</li>
                  ))}
                </ul>
              </div>
            )}
            {editable && !closed && (
              <details className="mt-4">
                <summary className="cursor-pointer list-none text-sm font-semibold text-brand-700">
                  Signaler un retard
                </summary>
                <div className="mt-3">
                  <ActionForm action={declareDelay.bind(null, diligence.id)} submitLabel="Signaler">
                    <div>
                      <label className="label">Motif *</label>
                      <input name="delayReason" required defaultValue={diligence.delayReason ?? ""} className="input" />
                    </div>
                    <div>
                      <label className="label">Date prévisionnelle *</label>
                      <input
                        name="expectedDate"
                        type="date"
                        required
                        defaultValue={asInputDate(diligence.expectedDate)}
                        className="input"
                      />
                    </div>
                  </ActionForm>
                </div>
              </details>
            )}
          </section>

          {roles.lead && (
            <section className="card p-6">
              <h2 className="mb-1 font-semibold text-brand-800">Validateur</h2>
              <p className="mb-3 text-sm text-zinc-500">
                {needsValidator(diligence.owner?.profile)
                  ? "Le responsable est un utilisateur : un validateur distinct est obligatoire."
                  : "Le responsable a qualité pour finaliser ; un validateur reste possible."}
              </p>
              <ActionForm action={setValidator.bind(null, diligence.id)} submitLabel="Enregistrer">
                <select name="validatorId" defaultValue={validatorChoiceValue(diligence)} className="input">
                  <option value="">— Aucun validateur distinct</option>
                  <optgroup label="Personnes">
                    {people
                      .filter((p) => p.id !== diligence.ownerId && !p.external)
                      .map((p) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                  </optgroup>
                  {committees.length > 0 && (
                    <optgroup label="Comités (validation collégiale)">
                      {committees.map((c) => (
                        <option key={c.id} value={`${COMMITTEE_PREFIX}${c.id}`}>{committeeLabel(c.name)}</option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {diligence.validatorTeam && (
                  <p className="mt-2 text-xs text-zinc-500">
                    Peuvent valider :{" "}
                    {diligence.validatorTeam.members
                      .filter((m) => committeeValidators([m], diligence.ownerId).length > 0)
                      .map((m) => displayName(m.user))
                      .join(", ") || "personne"}
                    .
                  </p>
                )}
              </ActionForm>
            </section>
          )}

          <section className="card p-6">
            <h2 className="mb-3 font-semibold text-brand-800">Historique</h2>
            {history.length === 0 ? (
              <p className="text-sm text-zinc-500">Aucune opération enregistrée.</p>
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
                          <span className="font-medium">{entry.field}</span> : {entry.oldValue ?? "—"} →{" "}
                          {entry.newValue ?? "—"}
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

/** Dépôt d'une pièce justificative, avec les mêmes contrôles que la gestion documentaire. */
function ProofForm({ diligenceId }: { diligenceId: string }) {
  return (
    <ActionForm action={uploadProof.bind(null, diligenceId)} submitLabel="Déposer" resetOnSuccess>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Intitulé</label>
          <input name="title" placeholder="Compte rendu, preuve de réalisation…" className="input" />
        </div>
        <div>
          <label className="label">Fichier *</label>
          <FileField required maxBytes={MAX_FILE_SIZE} extensions={ALLOWED_EXTENSION_LIST} />
        </div>
      </div>
    </ActionForm>
  );
}
