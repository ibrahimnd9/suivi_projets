import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Badge } from "@/components/ui";
import { KPI_FREQUENCY_LABELS } from "@/lib/monitoring";
import { PTBA_YEAR_STATUS_LABELS, PTBA_YEAR_STATUS_TONES } from "@/lib/strategy-labels";
import type { StructureLevel } from "@/lib/ptba-structure";
import { saveStructureNode } from "./structure-actions";
import { savePtbaYear } from "./actions";
import type { PtbaYearStatus } from "@/generated/prisma/enums";

type Option = { id: string; label: string };

export type NodeValues = Record<string, string | null | undefined>;

const asInputDate = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : "");

/** Onglets d'exercice et de vue, communs aux pages du PTBA. */
export function PtbaNav({
  years,
  selected,
  view,
}: {
  years: { id: string; year: number; label: string }[];
  selected: { id: string; status: PtbaYearStatus } | null;
  view: "structure" | "tableau" | "assistant";
}) {
  const base = { structure: "/ptba/structure", tableau: "/ptba", assistant: "/ptba/assistant" }[view];
  return (
    <div className="mb-4 space-y-3">
      {years.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {years.map((year) => (
            <Link
              key={year.id}
              href={`${base}?exercice=${year.id}`}
              className={`rounded-lg px-3 py-1.5 ${
                year.id === selected?.id ? "bg-brand-100 font-semibold text-brand-800" : "text-zinc-600 hover:bg-zinc-100"
              }`}
            >
              {year.year}
            </Link>
          ))}
          {selected && <Badge tone={PTBA_YEAR_STATUS_TONES[selected.status]}>{PTBA_YEAR_STATUS_LABELS[selected.status]}</Badge>}
        </div>
      )}
      {selected && (
        <nav className="flex flex-wrap gap-1 border-b border-zinc-200 text-sm" aria-label="Vues du PTBA">
          {[
            ["structure", "/ptba/structure", "Arborescence"],
            ["tableau", "/ptba", "Activités (tableau)"],
            ["assistant", "/ptba/assistant", "Assistant de construction"],
          ].map(([key, href, label]) => (
            <Link
              key={key}
              href={`${href}?exercice=${selected.id}`}
              className={`-mb-px border-b-2 px-3 py-2 ${
                view === key ? "border-brand-600 font-semibold text-brand-800" : "border-transparent text-zinc-600 hover:text-brand-700"
              }`}
            >
              {label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

/** Champs de l'exercice : création et modification. */
export function YearForm({
  year,
  plans,
  submitLabel,
}: {
  year?: {
    id: string;
    year: number;
    label: string;
    planId: string | null;
    status: PtbaYearStatus;
    startDate: Date | null;
    endDate: Date | null;
    comment: string | null;
  };
  plans: { id: string; code: string }[];
  submitLabel: string;
}) {
  const now = new Date().getFullYear();
  const y = year?.year ?? now;
  return (
    <ActionForm action={savePtbaYear.bind(null, year?.id ?? null)} submitLabel={submitLabel} resetOnSuccess={!year}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="label">Année *</label>
          <input name="year" type="number" min="2000" max="2100" defaultValue={y} className="input" />
        </div>
        <div>
          <label className="label">Intitulé *</label>
          <input name="label" required defaultValue={year?.label ?? `PTBA ${y}`} className="input" />
        </div>
        <div>
          <label className="label">Date de début *</label>
          <input name="startDate" type="date" required defaultValue={asInputDate(year?.startDate) || `${y}-01-01`} className="input" />
        </div>
        <div>
          <label className="label">Date de fin *</label>
          <input name="endDate" type="date" required defaultValue={asInputDate(year?.endDate) || `${y}-12-31`} className="input" />
        </div>
        <div>
          <label className="label">Plan stratégique (cadre pluriannuel)</label>
          <select name="planId" defaultValue={year?.planId ?? plans[0]?.id ?? ""} className="input">
            <option value="">—</option>
            {plans.map((p) => (
              <option key={p.id} value={p.id}>{p.code}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="label">Statut</label>
          <select name="status" defaultValue={year?.status ?? "PREPARATION"} className="input">
            {Object.entries(PTBA_YEAR_STATUS_LABELS).map(([key, label]) => (
              <option key={key} value={key}>{label}</option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="label">Description (contexte, hypothèses)</label>
          <textarea name="comment" rows={2} defaultValue={year?.comment ?? ""} className="input" />
        </div>
      </div>
    </ActionForm>
  );
}

/** Formulaire d'un axe, objectif, résultat ou IOV. Le parent est fixé à la création. */
export function NodeForm({
  level,
  id,
  parentId,
  parents,
  values,
  priorities = [],
  people = [],
  submitLabel,
}: {
  level: StructureLevel;
  id?: string;
  /** Parent imposé (champ caché) ; sinon `parents` donne la liste de choix. */
  parentId?: string;
  parents?: Option[];
  values?: NodeValues;
  priorities?: Option[];
  people?: Option[];
  submitLabel: string;
}) {
  const v = values ?? {};
  const parentLabel = { axe: "", objectif: "Axe parent *", resultat: "Objectif parent *", iov: "Résultat parent *" }[level];
  return (
    <ActionForm action={saveStructureNode.bind(null, level, id ?? null)} submitLabel={submitLabel} resetOnSuccess={!id}>
      <div className="grid gap-3 sm:grid-cols-2">
        {parentId ? (
          <input type="hidden" name="parentId" value={parentId} />
        ) : (
          <div className="sm:col-span-2">
            <label className="label">{parentLabel}</label>
            <select name="parentId" required className="input" defaultValue="">
              <option value="" disabled>Choisir…</option>
              {(parents ?? []).map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </div>
        )}

        {level === "resultat" ? (
          <>
            <div className="sm:col-span-2">
              <label className="label">Formulation du résultat *</label>
              <textarea name="statement" rows={2} required defaultValue={v.statement ?? ""} className="input"
                placeholder="Situation ou réalisation vérifiable, ex. « Les projets complexes sont livrés dans les délais »" />
            </div>
            <div className="sm:col-span-2">
              <label className="label">Description / conditions de réalisation</label>
              <textarea name="description" rows={2} defaultValue={v.description ?? ""} className="input" />
            </div>
          </>
        ) : (
          <>
            <div className="sm:col-span-2">
              <label className="label">Intitulé *</label>
              <input name="name" required defaultValue={v.name ?? ""} className="input" />
            </div>
            {level !== "iov" && (
              <div className="sm:col-span-2">
                <label className="label">Description</label>
                <textarea name="description" rows={2} defaultValue={v.description ?? ""} className="input" />
              </div>
            )}
          </>
        )}

        {level === "axe" && (
          <div className="sm:col-span-2">
            <label className="label">Référence documentaire</label>
            <input name="reference" defaultValue={v.reference ?? ""} className="input" placeholder="ex. PTBA 2026 v27022026, p. 2" />
          </div>
        )}

        {level === "objectif" && (
          <div>
            <label className="label">Priorité stratégique</label>
            <select name="priorityId" defaultValue={v.priorityId ?? ""} className="input">
              <option value="">—</option>
              {priorities.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </div>
        )}

        {level === "iov" && (
          <>
            <div className="sm:col-span-2">
              <label className="label">Définition / méthode de mesure</label>
              <textarea name="definition" rows={2} defaultValue={v.definition ?? ""} className="input" />
            </div>
            <div>
              <label className="label">Unité *</label>
              <input name="unit" required list="iov-units" defaultValue={v.unit ?? ""} className="input" />
              <datalist id="iov-units">
                {["%", "nombre", "FCFA", "jours", "taux", "score"].map((u) => <option key={u} value={u} />)}
              </datalist>
            </div>
            <div>
              <label className="label">Sens recherché</label>
              <select name="direction" defaultValue={v.direction ?? "HAUSSE"} className="input">
                <option value="HAUSSE">Hausse (plus c’est élevé, mieux c’est)</option>
                <option value="BAISSE">Baisse (plus c’est bas, mieux c’est)</option>
              </select>
            </div>
            <div>
              <label className="label">Valeur de référence</label>
              <input name="baseline" inputMode="decimal" defaultValue={v.baseline ?? ""} className="input" placeholder="Vide si inconnue" />
            </div>
            <div>
              <label className="label">Valeur cible</label>
              <input name="target" inputMode="decimal" defaultValue={v.target ?? ""} className="input" placeholder="Vide si inconnue" />
            </div>
            <div>
              <label className="label">Fréquence de mesure</label>
              <select name="frequency" defaultValue={v.frequency ?? "ANNUELLE"} className="input">
                {Object.entries(KPI_FREQUENCY_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>{label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Responsable de la donnée</label>
              <select name="ownerId" defaultValue={v.ownerId ?? ""} className="input">
                <option value="">—</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label className="label">Source de vérification</label>
              <input name="source" defaultValue={v.source ?? ""} className="input" placeholder="Rapport, PV, système, enquête…" />
            </div>
          </>
        )}
      </div>
    </ActionForm>
  );
}
