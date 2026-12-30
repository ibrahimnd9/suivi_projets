import { ActionForm } from "@/components/action-form";
import { Badge, EmptyState, formatAmount, formatDate, formatDateTime } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { displayName } from "@/lib/auth/session";
import { formatFileSize } from "@/lib/storage";
import {
  PTBA_DELIVERABLE_STATUS_LABELS,
  PTBA_DELIVERABLE_STATUS_TONES,
  PTBA_PREREQUISITE_STATUS_LABELS,
  PTBA_PREREQUISITE_STATUS_TONES,
  PTBA_ROLE_LABELS,
} from "@/lib/strategy-labels";
import {
  assignRole,
  deleteDeliverable,
  deletePrerequisite,
  endRole,
  reviewDeliverable,
  saveBudget,
  saveDeliverable,
  savePrerequisite,
  submitDeliverable,
  updatePrerequisiteStatus,
} from "../execution-actions";
import type { PtbaDeliverableStatus, PtbaPrerequisiteStatus, PtbaRole } from "@/generated/prisma/enums";

/**
 * Sections « exécution » de la fiche activité (lot P2). Les droits sont calculés par la page ;
 * chaque action les vérifie de nouveau côté serveur.
 */

type Person = { id: string; firstName: string; lastName: string; active?: boolean };
type Option = { id: string; label: string; active?: boolean };
const personLabel = (p: Person) => `${p.lastName.toUpperCase()} ${p.firstName}`;
const inputDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const amountText = (v: { toString(): string } | null) => (v === null ? "" : String(Number(v)));

function PeopleSelect({ name, people, value, placeholder = "—", required = false }: {
  name: string; people: Person[]; value?: string | null; placeholder?: string; required?: boolean;
}) {
  return (
    <select name={name} defaultValue={value ?? ""} required={required} className="input">
      <option value="">{placeholder}</option>
      {people.map((p) => (
        <option key={p.id} value={p.id}>{personLabel(p)}</option>
      ))}
    </select>
  );
}

function OptionSelect({ name, options, value, placeholder = "—" }: { name: string; options: Option[]; value?: string | null; placeholder?: string }) {
  return (
    <select name={name} defaultValue={value ?? ""} className="input">
      <option value="">{placeholder}</option>
      {options.filter((o) => o.active !== false || o.id === value).map((o) => (
        <option key={o.id} value={o.id}>{o.label}</option>
      ))}
    </select>
  );
}

const inactive = (p: Person | null | undefined) =>
  p && p.active === false ? <Badge tone="red">compte désactivé</Badge> : null;

// ─── Rôles ───────────────────────────────────────────────────────────────────

export type RoleRow = {
  id: string; role: PtbaRole; startDate: Date; endDate: Date | null; endReason: string | null;
  user: Person; assignedBy: Person | null;
};

export function RolesSection({ activityId, roles, people, canManage, canSetPrincipal, editable }: {
  activityId: string; roles: RoleRow[]; people: Person[]; canManage: boolean; canSetPrincipal: boolean; editable: boolean;
}) {
  const current = roles.filter((r) => r.endDate === null);
  const history = roles.filter((r) => r.endDate !== null);
  const assignable = (Object.keys(PTBA_ROLE_LABELS) as PtbaRole[]).filter((r) => (r === "PRINCIPAL" ? canSetPrincipal : canManage));
  return (
    <section id="roles" className="card p-6">
      <h2 className="mb-1 font-semibold text-brand-800">Rôles sur l’activité</h2>
      <p className="mb-3 text-xs text-zinc-500">
        Le rôle sur l’activité est distinct du profil de la personne dans la plateforme. Un remplacement clôt le rôle
        précédent à la date d’effet : l’historique est conservé.
      </p>
      <table className="data-table">
        <thead><tr><th>Rôle</th><th>Titulaire</th><th>Depuis le</th><th /></tr></thead>
        <tbody>
          {(["PRINCIPAL", "SECONDAIRE", "SUPERVISEUR", "VALIDATEUR"] as PtbaRole[]).map((role) => {
            const row = current.find((r) => r.role === role);
            return (
              <tr key={role}>
                <td className="text-zinc-500">{PTBA_ROLE_LABELS[role]}{role === "PRINCIPAL" && " *"}</td>
                <td className="font-medium">{row ? <>{displayName(row.user)} {inactive(row.user)}</> : <span className="text-zinc-400">Non désigné</span>}</td>
                <td>{row ? formatDate(row.startDate) : "—"}</td>
                <td className="text-right">
                  {row && role !== "PRINCIPAL" && canManage && editable && (
                    <form action={endRole.bind(null, row.id)}>
                      <SubmitButton className="btn btn-secondary px-2 py-0.5 text-xs" pendingLabel="…" confirm={`Mettre fin au rôle de ${displayName(row.user)} ?`}>
                        Retirer
                      </SubmitButton>
                    </form>
                  )}
                </td>
              </tr>
            );
          })}
          {current.filter((r) => r.role === "PARTICIPANT").map((row) => (
            <tr key={row.id}>
              <td className="text-zinc-500">Participant</td>
              <td className="font-medium">{displayName(row.user)} {inactive(row.user)}</td>
              <td>{formatDate(row.startDate)}</td>
              <td className="text-right">
                {canManage && editable && (
                  <form action={endRole.bind(null, row.id)}>
                    <SubmitButton className="btn btn-secondary px-2 py-0.5 text-xs" pendingLabel="…" confirm={`Retirer ${displayName(row.user)} des participants ?`}>
                      Retirer
                    </SubmitButton>
                  </form>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {editable && assignable.length > 0 && (
        <details className="mt-4 rounded-lg border border-zinc-200 p-3">
          <summary className="cursor-pointer text-sm font-medium text-brand-700">Affecter ou remplacer</summary>
          <ActionForm action={assignRole.bind(null, activityId)} submitLabel="Affecter" className="mt-3 grid gap-3 sm:grid-cols-2" resetOnSuccess>
            <div>
              <label className="label">Rôle *</label>
              <select name="role" required className="input" defaultValue="">
                <option value="" disabled>Choisir…</option>
                {assignable.map((r) => <option key={r} value={r}>{PTBA_ROLE_LABELS[r]}</option>)}
              </select>
            </div>
            <div>
              <label className="label">Personne</label>
              <PeopleSelect name="userId" people={people} placeholder="Aucune (vacance du rôle)" />
            </div>
            <div>
              <label className="label">Date d’effet</label>
              <input type="date" name="startDate" className="input" />
              <p className="mt-1 text-xs text-zinc-500">Aujourd’hui si vide.</p>
            </div>
            <div>
              <label className="label">Motif du changement</label>
              <input name="reason" className="input" placeholder="Remplacement, départ, réorganisation…" />
            </div>
          </ActionForm>
        </details>
      )}

      {history.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm text-zinc-600">Historique des remplacements ({history.length})</summary>
          <ul className="mt-2 space-y-1 text-sm text-zinc-600">
            {history.map((r) => (
              <li key={r.id}>
                {PTBA_ROLE_LABELS[r.role]} : <span className="font-medium">{displayName(r.user)}</span> du {formatDate(r.startDate)} au{" "}
                {formatDate(r.endDate)}{r.endReason && ` (${r.endReason})`}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

// ─── Livrables ───────────────────────────────────────────────────────────────

export type DeliverableRow = {
  id: string; title: string; description: string | null; typeId: string | null; type: { label: string } | null;
  mandatory: boolean; plannedDate: Date | null; actualDate: Date | null; status: PtbaDeliverableStatus; comment: string | null;
  link: string | null; fileName: string | null; size: number | null; storageKey: string | null;
  producerId: string | null; producer: Person | null; validatorId: string | null; validator: Person | null;
  submittedAt: Date | null; submittedBy: Person | null; validatedAt: Date | null; validatedBy: Person | null;
  canSubmit: boolean; canReview: boolean;
};

function DeliverableFields({ people, types, value }: { people: Person[]; types: Option[]; value?: DeliverableRow }) {
  return (
    <>
      <div className="sm:col-span-2">
        <label className="label">Intitulé *</label>
        <input name="title" required defaultValue={value?.title} className="input" />
      </div>
      <div className="sm:col-span-2">
        <label className="label">Description</label>
        <textarea name="description" rows={2} defaultValue={value?.description ?? ""} className="input" />
      </div>
      <div>
        <label className="label">Type</label>
        <OptionSelect name="typeId" options={types} value={value?.typeId} />
      </div>
      <div>
        <label className="label">Date prévisionnelle</label>
        <input type="date" name="plannedDate" defaultValue={inputDate(value?.plannedDate ?? null)} className="input" />
      </div>
      <div>
        <label className="label">Responsable de production</label>
        <PeopleSelect name="producerId" people={people} value={value?.producerId} />
      </div>
      <div>
        <label className="label">Validateur</label>
        <PeopleSelect name="validatorId" people={people} value={value?.validatorId} placeholder="Validateur de l’activité" />
      </div>
      <label className="flex items-center gap-2 text-sm text-zinc-700 sm:col-span-2">
        <input type="checkbox" name="mandatory" defaultChecked={value?.mandatory ?? true} className="accent-brand-600" />
        Livrable obligatoire
      </label>
    </>
  );
}

export function DeliverablesSection({ activityId, deliverables, people, types, canManage, editable }: {
  activityId: string; deliverables: DeliverableRow[]; people: Person[]; types: Option[]; canManage: boolean; editable: boolean;
}) {
  const validated = deliverables.filter((d) => d.status === "VALIDE").length;
  return (
    <section id="livrables" className="card p-6">
      <h2 className="mb-1 font-semibold text-brand-800">Livrables ({validated}/{deliverables.length} validés)</h2>
      <p className="mb-3 text-xs text-zinc-500">
        La preuve (fichier ou lien) est déposée puis soumise ; le validateur désigné, distinct de la personne qui soumet,
        valide ou demande une correction.
      </p>
      {deliverables.length === 0 && <EmptyState>Aucun livrable défini.</EmptyState>}
      <ul className="space-y-3">
        {deliverables.map((d) => (
          <li key={d.id} className="rounded-lg border border-zinc-200 p-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="font-medium text-zinc-800">
                  {d.title}
                  {!d.mandatory && <span className="ml-2 text-xs font-normal text-zinc-500">(facultatif)</span>}
                </p>
                <p className="text-xs text-zinc-500">
                  {d.type?.label ?? "Type non précisé"} · échéance {formatDate(d.plannedDate)}
                  {d.actualDate && ` · produit le ${formatDate(d.actualDate)}`}
                  {d.producer && <> · production : {displayName(d.producer)} {inactive(d.producer)}</>}
                  {d.validator && <> · validation : {displayName(d.validator)} {inactive(d.validator)}</>}
                </p>
              </div>
              <Badge tone={PTBA_DELIVERABLE_STATUS_TONES[d.status]}>{PTBA_DELIVERABLE_STATUS_LABELS[d.status]}</Badge>
            </div>
            {d.description && <p className="mt-1 text-zinc-600">{d.description}</p>}
            {(d.storageKey || d.link) && (
              <p className="mt-2 flex flex-wrap gap-3">
                {d.storageKey && (
                  <a href={`/api/ptba/preuves/livrable/${d.id}`} className="text-brand-700 hover:underline">
                    Preuve : {d.fileName}{d.size ? ` (${formatFileSize(d.size)})` : ""}
                  </a>
                )}
                {d.link && <a href={d.link} target="_blank" rel="noreferrer noopener" className="text-brand-700 hover:underline">Lien de preuve</a>}
              </p>
            )}
            {(d.submittedAt || d.validatedAt || d.comment) && (
              <p className="mt-1 text-xs text-zinc-500">
                {d.submittedAt && `Soumis le ${formatDateTime(d.submittedAt)}${d.submittedBy ? ` par ${displayName(d.submittedBy)}` : ""}. `}
                {d.validatedAt && `Validé le ${formatDateTime(d.validatedAt)}${d.validatedBy ? ` par ${displayName(d.validatedBy)}` : ""}. `}
                {d.comment && `Commentaire : ${d.comment}`}
              </p>
            )}

            {editable && d.canSubmit && (d.status === "A_PRODUIRE" || d.status === "A_CORRIGER") && (
              <details className="mt-2">
                <summary className="cursor-pointer text-brand-700">Déposer la preuve et soumettre</summary>
                <ActionForm action={submitDeliverable.bind(null, d.id)} submitLabel="Soumettre à validation" className="mt-2 grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label">Fichier</label>
                    <input type="file" name="file" className="input" />
                  </div>
                  <div>
                    <label className="label">ou lien</label>
                    <input name="link" type="url" defaultValue={d.link ?? ""} className="input" placeholder="https://…" />
                  </div>
                  <div>
                    <label className="label">Date réelle de production</label>
                    <input type="date" name="actualDate" className="input" />
                  </div>
                  <div>
                    <label className="label">Commentaire</label>
                    <input name="comment" className="input" />
                  </div>
                </ActionForm>
              </details>
            )}
            {editable && d.canReview && (
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                <ActionForm action={reviewDeliverable.bind(null, d.id, "VALIDE")} submitLabel="Valider le livrable" className="space-y-2">
                  <input name="comment" className="input" placeholder="Commentaire (facultatif)" aria-label="Commentaire de validation" />
                </ActionForm>
                <ActionForm action={reviewDeliverable.bind(null, d.id, "A_CORRIGER")} submitLabel="Demander une correction" className="space-y-2">
                  <input name="comment" className="input" placeholder="Corrections attendues *" aria-label="Corrections attendues" />
                </ActionForm>
              </div>
            )}
            {editable && canManage && d.status !== "VALIDE" && (
              <details className="mt-2">
                <summary className="cursor-pointer text-zinc-600">Modifier</summary>
                <ActionForm action={saveDeliverable.bind(null, activityId, d.id)} className="mt-2 grid gap-3 sm:grid-cols-2">
                  <DeliverableFields people={people} types={types} value={d} />
                </ActionForm>
                {d.status !== "SOUMIS" && (
                  <form action={deleteDeliverable.bind(null, d.id)} className="mt-2">
                    <SubmitButton className="btn btn-danger px-2 py-1 text-xs" pendingLabel="…" confirm={`Supprimer le livrable « ${d.title} » ?`}>
                      Supprimer
                    </SubmitButton>
                  </form>
                )}
              </details>
            )}
          </li>
        ))}
      </ul>
      {editable && canManage && (
        <details className="mt-4 rounded-lg border border-zinc-200 p-3">
          <summary className="cursor-pointer text-sm font-medium text-brand-700">Ajouter un livrable</summary>
          <ActionForm action={saveDeliverable.bind(null, activityId, null)} submitLabel="Ajouter" className="mt-3 grid gap-3 sm:grid-cols-2" resetOnSuccess>
            <DeliverableFields people={people} types={types} />
          </ActionForm>
        </details>
      )}
    </section>
  );
}

// ─── Préalables ──────────────────────────────────────────────────────────────

export type PrerequisiteRow = {
  id: string; description: string; categoryId: string | null; category: { label: string } | null; blocking: boolean;
  ownerId: string | null; owner: Person | null; expectedDate: Date | null; status: PtbaPrerequisiteStatus; comment: string | null;
  fileName: string | null; storageKey: string | null; atRisk: boolean; canUpdate: boolean;
};

function PrerequisiteFields({ people, categories, value }: { people: Person[]; categories: Option[]; value?: PrerequisiteRow }) {
  return (
    <>
      <div className="sm:col-span-2">
        <label className="label">Description *</label>
        <textarea name="description" rows={2} required defaultValue={value?.description} className="input" />
      </div>
      <div>
        <label className="label">Catégorie *</label>
        <OptionSelect name="categoryId" options={categories} value={value?.categoryId} placeholder="Choisir…" />
      </div>
      <div>
        <label className="label">Responsable</label>
        <PeopleSelect name="ownerId" people={people} value={value?.ownerId} />
      </div>
      <div>
        <label className="label">Date attendue</label>
        <input type="date" name="expectedDate" defaultValue={inputDate(value?.expectedDate ?? null)} className="input" />
      </div>
      <label className="flex items-center gap-2 self-end pb-2 text-sm text-zinc-700">
        <input type="checkbox" name="blocking" defaultChecked={value?.blocking ?? false} className="accent-brand-600" />
        Bloquant pour le démarrage ou l’échéance
      </label>
    </>
  );
}

export function PrerequisitesSection({ activityId, prerequisites, people, categories, canManage, editable }: {
  activityId: string; prerequisites: PrerequisiteRow[]; people: Person[]; categories: Option[]; canManage: boolean; editable: boolean;
}) {
  return (
    <section id="prealables" className="card p-6">
      <h2 className="mb-1 font-semibold text-brand-800">Préalables ({prerequisites.length})</h2>
      <p className="mb-3 text-xs text-zinc-500">
        Un préalable bloquant non levé signale un risque dès que sa date attendue est passée ou que l’activité démarre
        dans moins de 15 jours.
      </p>
      {prerequisites.length === 0 && <EmptyState>Aucun préalable.</EmptyState>}
      <ul className="space-y-3">
        {prerequisites.map((p) => (
          <li key={p.id} className={`rounded-lg border p-3 text-sm ${p.atRisk ? "border-red-300 bg-red-50/40" : "border-zinc-200"}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="font-medium text-zinc-800">{p.description}</p>
              <div className="flex gap-1">
                {p.blocking && <Badge tone="amber">Bloquant</Badge>}
                {p.atRisk && <Badge tone="red">Risque</Badge>}
                <Badge tone={PTBA_PREREQUISITE_STATUS_TONES[p.status]}>{PTBA_PREREQUISITE_STATUS_LABELS[p.status]}</Badge>
              </div>
            </div>
            <p className="text-xs text-zinc-500">
              {p.category?.label ?? <span className="text-amber-700">À catégoriser</span>} · attendu le {formatDate(p.expectedDate)}
              {p.owner && <> · responsable : {displayName(p.owner)} {inactive(p.owner)}</>}
            </p>
            {p.comment && <p className="mt-1 text-zinc-600">{p.comment}</p>}
            {p.storageKey && (
              <a href={`/api/ptba/preuves/prealable/${p.id}`} className="mt-1 inline-block text-brand-700 hover:underline">Pièce : {p.fileName}</a>
            )}
            {editable && p.canUpdate && (
              <details className="mt-2">
                <summary className="cursor-pointer text-brand-700">Mettre à jour le statut</summary>
                <ActionForm action={updatePrerequisiteStatus.bind(null, p.id)} className="mt-2 grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className="label">Statut</label>
                    <select name="status" defaultValue={p.status} className="input">
                      {Object.entries(PTBA_PREREQUISITE_STATUS_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="label">Commentaire</label>
                    <input name="comment" className="input" />
                  </div>
                  <div>
                    <label className="label">Pièce justificative</label>
                    <input type="file" name="file" className="input" />
                  </div>
                </ActionForm>
              </details>
            )}
            {editable && canManage && (
              <details className="mt-2">
                <summary className="cursor-pointer text-zinc-600">Modifier</summary>
                <ActionForm action={savePrerequisite.bind(null, activityId, p.id)} className="mt-2 grid gap-3 sm:grid-cols-2">
                  <PrerequisiteFields people={people} categories={categories} value={p} />
                </ActionForm>
                <form action={deletePrerequisite.bind(null, p.id)} className="mt-2">
                  <SubmitButton className="btn btn-danger px-2 py-1 text-xs" pendingLabel="…" confirm="Supprimer ce préalable ?">Supprimer</SubmitButton>
                </form>
              </details>
            )}
          </li>
        ))}
      </ul>
      {editable && canManage && (
        <details className="mt-4 rounded-lg border border-zinc-200 p-3">
          <summary className="cursor-pointer text-sm font-medium text-brand-700">Ajouter un préalable</summary>
          <ActionForm action={savePrerequisite.bind(null, activityId, null)} submitLabel="Ajouter" className="mt-3 grid gap-3 sm:grid-cols-2" resetOnSuccess>
            <PrerequisiteFields people={people} categories={categories} />
          </ActionForm>
        </details>
      )}
    </section>
  );
}

// ─── Budget par nature ───────────────────────────────────────────────────────

export type BudgetLineRow = {
  natureId: string; planned: { toString(): string }; source: string | null; updatedAt: Date;
  q1: { toString(): string } | null; q2: { toString(): string } | null; q3: { toString(): string } | null; q4: { toString(): string } | null;
};

export function BudgetLinesTable({ natures, lines, planned }: { natures: Option[]; lines: BudgetLineRow[]; planned: number }) {
  const shown = natures.filter((n) => n.active !== false || lines.some((l) => l.natureId === n.id));
  const hasSplit = lines.some((l) => [l.q1, l.q2, l.q3, l.q4].some((v) => v !== null));
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th>Nature de dépense</th><th>Montant prévu</th><th>Part</th>
          {hasSplit && <><th>T1</th><th>T2</th><th>T3</th><th>T4</th></>}
          <th>Source et mise à jour</th>
        </tr>
      </thead>
      <tbody>
        {shown.map((nature) => {
          const line = lines.find((l) => l.natureId === nature.id);
          const value = line ? Number(line.planned) : 0;
          return (
            <tr key={nature.id}>
              <td>{nature.label}</td>
              <td className="whitespace-nowrap">{formatAmount(value)}</td>
              <td>{planned > 0 ? `${Math.round((value / planned) * 100)} %` : "Non calculable"}</td>
              {hasSplit && [line?.q1, line?.q2, line?.q3, line?.q4].map((q, i) => (
                <td key={i} className="whitespace-nowrap text-zinc-600">{q === null || q === undefined ? "—" : formatAmount(Number(q))}</td>
              ))}
              <td className="text-xs text-zinc-500">{line ? `${line.source ?? "Source non précisée"} · ${formatDate(line.updatedAt)}` : "—"}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function BudgetForm({ activityId, natures, lines, committed, paid, spendingSource }: {
  activityId: string; natures: Option[]; lines: BudgetLineRow[];
  committed: { toString(): string }; paid: { toString(): string }; spendingSource: string | null;
}) {
  const shown = natures.filter((n) => n.active !== false || lines.some((l) => l.natureId === n.id));
  return (
    <details className="mt-5 rounded-lg border border-zinc-200 p-3">
      <summary className="cursor-pointer text-sm font-medium text-brand-700">Saisir le budget</summary>
      <ActionForm action={saveBudget.bind(null, activityId)} submitLabel="Enregistrer le budget" className="mt-3 space-y-4">
        <p className="text-xs text-zinc-500">
          Ventilation trimestrielle facultative : si vous la renseignez, elle doit totaliser le montant prévu. Les natures se
          gèrent dans Administration › Référentiels.
        </p>
        <div className="overflow-x-auto">
          <table className="data-table">
            <thead><tr><th>Nature</th><th>Prévu</th><th>T1</th><th>T2</th><th>T3</th><th>T4</th><th>Source</th></tr></thead>
            <tbody>
              {shown.map((nature) => {
                const line = lines.find((l) => l.natureId === nature.id);
                const prefix = `n_${nature.id}`;
                return (
                  <tr key={nature.id}>
                    <td className="whitespace-nowrap">{nature.label}</td>
                    <td><input name={`${prefix}_planned`} inputMode="decimal" defaultValue={line ? amountText(line.planned) : "0"} className="input w-32" aria-label={`${nature.label} — prévu`} /></td>
                    {(["q1", "q2", "q3", "q4"] as const).map((q) => (
                      <td key={q}><input name={`${prefix}_${q}`} inputMode="decimal" defaultValue={line ? amountText(line[q]) : ""} className="input w-28" aria-label={`${nature.label} — ${q.toUpperCase()}`} /></td>
                    ))}
                    <td><input name={`${prefix}_source`} defaultValue={line?.source ?? ""} className="input w-44" placeholder="Budget voté, arbitrage…" aria-label={`${nature.label} — source`} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="label">Engagé hors projets</label>
            <input name="committed" inputMode="decimal" defaultValue={amountText(committed)} className="input" />
          </div>
          <div>
            <label className="label">Payé hors projets</label>
            <input name="paid" inputMode="decimal" defaultValue={amountText(paid)} className="input" />
          </div>
          <div>
            <label className="label">Source des montants exécutés</label>
            <input name="spendingSource" defaultValue={spendingSource ?? ""} className="input" placeholder="Comptabilité, état d’exécution…" />
          </div>
        </div>
      </ActionForm>
    </details>
  );
}

