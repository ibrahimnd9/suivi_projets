"use client";

import { useState } from "react";
import { FormMessage } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { useFormAction } from "@/components/use-form-action";
import { changeStatus } from "@/app/(app)/projets/diligence-actions";

type Transition = { to: string; label: string; reason?: "obligatoire" };

/**
 * Boutons de transition du circuit de validation. Le motif n'est demandé que
 * pour les décisions qui l'exigent (blocage, retour à corriger, annulation…).
 */
export function StatusActions({ diligenceId, transitions }: { diligenceId: string; transitions: Transition[] }) {
  const { state, action, onSubmit, pending } = useFormAction(changeStatus.bind(null, diligenceId));
  const [selected, setSelected] = useState<Transition | null>(null);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {transitions.map((transition) => (
          <button
            key={transition.to}
            type="button"
            onClick={() => setSelected(selected?.to === transition.to ? null : transition)}
            className={`btn px-3 py-1.5 text-sm ${selected?.to === transition.to ? "btn-primary" : "btn-secondary"}`}
          >
            {transition.label}
          </button>
        ))}
      </div>

      {selected && (
        <form action={action} onSubmit={onSubmit} className="space-y-3 rounded-lg bg-zinc-50 p-3">
          <input type="hidden" name="to" value={selected.to} />
          <div>
            <label className="label">
              Motif {selected.reason === "obligatoire" ? "*" : "(facultatif)"}
            </label>
            <textarea
              name="reason"
              rows={2}
              required={selected.reason === "obligatoire"}
              className="input"
              placeholder={selected.reason === "obligatoire" ? "Décision à motiver" : "Observation"}
            />
          </div>
          <SubmitButton pending={pending}>Confirmer : {selected.label}</SubmitButton>
        </form>
      )}

      <FormMessage state={state} />
    </div>
  );
}
