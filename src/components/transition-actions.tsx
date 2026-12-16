"use client";

import { useState } from "react";
import { FormMessage, type FormState } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { useFormAction } from "@/components/use-form-action";

type Transition = { to: string; label: string; reason?: "obligatoire"; prompt?: string };

/**
 * Boutons d'un circuit de statuts (livrables SF-07, incidents SF-10). Le motif n'est demandé que pour
 * les décisions qui l'exigent ; le serveur revérifie droits et conditions.
 */
export function TransitionActions({
  action,
  transitions,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  transitions: Transition[];
}) {
  const { state, action: dispatch, onSubmit, pending } = useFormAction(action);
  const [selected, setSelected] = useState<Transition | null>(null);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {transitions.map((transition) => (
          <button
            key={transition.to}
            type="button"
            onClick={() => setSelected(selected?.to === transition.to ? null : transition)}
            className={`btn px-2 py-1 text-xs ${selected?.to === transition.to ? "btn-primary" : "btn-secondary"}`}
          >
            {transition.label}
          </button>
        ))}
      </div>
      {selected && (
        <form action={dispatch} onSubmit={onSubmit} className="space-y-2 rounded-lg bg-zinc-50 p-2">
          <input type="hidden" name="to" value={selected.to} />
          <textarea
            name="reason"
            rows={2}
            required={selected.reason === "obligatoire"}
            className="input text-sm"
            placeholder={selected.prompt ?? (selected.reason === "obligatoire" ? "Motif (obligatoire)" : "Observation (facultative)")}
          />
          <SubmitButton pending={pending}>Confirmer : {selected.label}</SubmitButton>
        </form>
      )}
      <FormMessage state={state} />
    </div>
  );
}
