"use client";

import { useState } from "react";
import { FieldError, FormMessage, type FormState } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { useFormAction } from "@/components/use-form-action";
import { PTBA_ACTIVITY_STATUS_LABELS } from "@/lib/strategy-labels";
import { quarterLabels, quartersFromDates } from "@/lib/ptba-periods";
import type { PtbaActivityStatus } from "@/generated/prisma/enums";

type Option = { id: string; label: string };

export type ResultOption = { id: string; code: string; label: string; group: string; indicators: Option[] };

export type ActivityValues = {
  code: string;
  legacyCode: string | null;
  name: string;
  description: string | null;
  resultId: string | null;
  indicatorIds: string[];
  ownerId: string | null;
  directionId: string | null;
  startDate: string | null;
  endDate: string | null;
  priorityId: string | null;
  status: PtbaActivityStatus;
  progressManual: string | null;
  progressComment: string | null;
};

export function ActivityForm({
  action,
  yearId,
  year,
  bounds,
  values,
  defaultResultId,
  results,
  people,
  directions,
  priorities,
  submitLabel,
  resetOnSuccess = false,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  yearId: string;
  /** Année de l'exercice : les trimestres sont calculés sur cette année civile. */
  year: number;
  bounds: { start: string; end: string };
  values?: ActivityValues;
  defaultResultId?: string;
  results: ResultOption[];
  people: Option[];
  directions: Option[];
  priorities: Option[];
  submitLabel: string;
  resetOnSuccess?: boolean;
}) {
  const { state, action: formAction, onSubmit, pending } = useFormAction(action);
  const [resultId, setResultId] = useState(values?.resultId ?? defaultResultId ?? "");
  const [indicatorIds, setIndicatorIds] = useState<string[]>(values?.indicatorIds ?? []);
  const [dates, setDates] = useState({ start: values?.startDate ?? "", end: values?.endDate ?? "" });
  const quarters = quarterLabels(quartersFromDates(dates.start, dates.end, year));
  const result = results.find((r) => r.id === resultId);
  const groups = [...new Set(results.map((r) => r.group))];
  const key = resetOnSuccess ? (state?.nonce ?? 0) : "form";

  const toggleIndicator = (id: string) =>
    setIndicatorIds((current) => (current.includes(id) ? current.filter((v) => v !== id) : [...current, id]));
  const outside = !!dates.start && !!dates.end && (dates.start < bounds.start || dates.end > bounds.end);

  return (
    <form action={formAction} onSubmit={onSubmit} className="space-y-5" key={key}>
      <input type="hidden" name="yearId" value={yearId} />
      <input type="hidden" name="indicators" value={indicatorIds.filter((id) => result?.indicators.some((i) => i.id === id)).join(",")} />

      <section>
        <h3 className="mb-3 text-sm font-semibold text-brand-800">Rattachement et identification</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="label">Résultat attendu *</label>
            <select name="resultId" value={resultId} onChange={(e) => setResultId(e.target.value)} required className="input">
              <option value="" disabled>Choisir le résultat auquel l’activité contribue…</option>
              {groups.map((group) => (
                <optgroup key={group} label={group}>
                  {results.filter((r) => r.group === group).map((r) => (
                    <option key={r.id} value={r.id}>{r.label}</option>
                  ))}
                </optgroup>
              ))}
            </select>
            <FieldError state={state} name="resultId" />
            {results.length === 0 && (
              <p className="mt-1 text-xs text-amber-700">Aucun résultat attendu actif : construisez d’abord la structure (axes, objectifs, résultats).</p>
            )}
          </div>
          <div>
            <label className="label">Code activité</label>
            <p className="input bg-zinc-50 font-mono text-sm text-zinc-600">
              {values?.code && !values.code.startsWith("~") ? values.code : result ? `${result.code}.… (attribué à l’enregistrement)` : "Attribué automatiquement"}
            </p>
            {values?.legacyCode && <p className="mt-1 text-xs text-zinc-400">Ancien code : {values.legacyCode}</p>}
          </div>
          <div>
            <label className="label">IOV contributifs</label>
            <div className="flex min-h-10 flex-col gap-1 rounded-lg border border-zinc-300 bg-white px-3 py-2">
              {!result || result.indicators.length === 0 ? (
                <span className="text-xs text-zinc-500">{result ? "Ce résultat n’a pas encore d’IOV." : "Choisissez d’abord le résultat."}</span>
              ) : (
                result.indicators.map((indicator) => (
                  <label key={indicator.id} className="flex items-center gap-2 text-sm text-zinc-700">
                    <input type="checkbox" checked={indicatorIds.includes(indicator.id)} onChange={() => toggleIndicator(indicator.id)} className="accent-brand-600" />
                    {indicator.label}
                  </label>
                ))
              )}
            </div>
          </div>
          <div className="sm:col-span-2">
            <label className="label">Intitulé *</label>
            <input name="name" defaultValue={values?.name} required className="input" placeholder="Court et orienté action" />
            <FieldError state={state} name="name" />
          </div>
          <div className="sm:col-span-2">
            <label className="label">Description détaillée</label>
            <textarea name="description" rows={2} defaultValue={values?.description ?? ""} className="input" placeholder="Objectif opérationnel, périmètre, méthode" />
          </div>
        </div>
      </section>

      <section className="border-t border-zinc-100 pt-4">
        <h3 className="mb-3 text-sm font-semibold text-brand-800">Exécution</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label">Responsable principal *</label>
            <select name="ownerId" defaultValue={values?.ownerId ?? ""} required className="input">
              <option value="" disabled>Choisir…</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
            <FieldError state={state} name="ownerId" />
          </div>
          <div>
            <label className="label">Direction pilote *</label>
            <select name="directionId" defaultValue={values?.directionId ?? ""} required className="input">
              <option value="" disabled>Choisir…</option>
              {directions.map((d) => (
                <option key={d.id} value={d.id}>{d.label}</option>
              ))}
            </select>
            <FieldError state={state} name="directionId" />
          </div>
          <div>
            <label className="label">Date de début *</label>
            <input name="startDate" type="date" required min={bounds.start} max={bounds.end} value={dates.start}
              onChange={(e) => setDates((d) => ({ ...d, start: e.target.value }))} className="input" />
            <FieldError state={state} name="startDate" />
          </div>
          <div>
            <label className="label">Date de fin *</label>
            <input name="endDate" type="date" required min={dates.start || bounds.start} max={bounds.end} value={dates.end}
              onChange={(e) => setDates((d) => ({ ...d, end: e.target.value }))} className="input" />
            <FieldError state={state} name="endDate" />
          </div>
          <div className="sm:col-span-2 text-sm">
            <span className="text-zinc-500">Trimestres de réalisation (déduits des dates) : </span>
            <span className="font-semibold text-brand-800">{quarters.length > 0 ? quarters.join(", ") : "—"}</span>
            {outside && <p className="mt-1 text-xs text-red-600">La période doit s’inscrire dans l’exercice ({bounds.start} au {bounds.end}).</p>}
          </div>
          <div>
            <label className="label">Priorité</label>
            <select name="priorityId" defaultValue={values?.priorityId ?? ""} className="input">
              <option value="">—</option>
              {priorities.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">Statut</label>
            <select name="status" defaultValue={values?.status ?? "NON_DEMARREE"} className="input">
              {Object.entries(PTBA_ACTIVITY_STATUS_LABELS).map(([key, label]) => (
                <option key={key} value={key}>{label}</option>
              ))}
            </select>
          </div>
          <p className="sm:col-span-2 text-xs text-zinc-500">
            Les autres rôles (secondaire, superviseur, validateur, participants), les livrables, les préalables et le budget
            par nature se renseignent sur la fiche de l’activité, une fois celle-ci créée.
          </p>
        </div>
      </section>

      <section className="border-t border-zinc-100 pt-4">
        <h3 className="mb-1 text-sm font-semibold text-brand-800">Avancement</h3>
        <p className="mb-3 text-xs text-zinc-500">
          Laissez vide pour que l’avancement soit calculé à partir des projets liés, au prorata de leur contribution.
        </p>
        <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
          <div>
            <label className="label">Avancement forcé (%)</label>
            <input
              name="progressManual"
              type="number"
              min="0"
              max="100"
              step="1"
              defaultValue={values?.progressManual ?? ""}
              className="input"
            />
            <FieldError state={state} name="progressManual" />
          </div>
          <div>
            <label className="label">Justification</label>
            <input name="progressComment" defaultValue={values?.progressComment ?? ""} className="input" />
            <FieldError state={state} name="progressComment" />
          </div>
        </div>
      </section>

      <FormMessage state={state} />
      <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
    </form>
  );
}
