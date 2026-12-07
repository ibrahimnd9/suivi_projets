import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth/session";
import {
  DEFAULT_ALERTS,
  DEFAULT_WEIGHTS,
  WEIGHT_LABELS,
  getAlertSettings,
  getHealthWeights,
} from "@/lib/settings";
import { ALLOWED_EXTENSIONS, checkStorage } from "@/lib/storage";
import { Badge, PageHeader } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { saveAlertSettings, saveHealthWeights } from "./actions";

export const metadata: Metadata = { title: "Paramètres" };

export default async function SettingsPage() {
  await requirePermission("admin.referentiels");
  const [weights, alerts] = await Promise.all([getHealthWeights(), getAlertSettings()]);
  const storage = await checkStorage();
  const total = Object.values(weights).reduce((sum, value) => sum + value, 0);

  return (
    <>
      <PageHeader
        title="Paramètres généraux"
        description="Pondérations du score de santé et seuils déclenchant les alertes."
      />

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="font-semibold text-brand-800">Score de santé des projets</h2>
          <p className="mb-4 text-sm text-zinc-500">
            Répartition des points entre les composantes (total actuel : {total} %). Une composante sans donnée est
            ignorée, son poids est réparti sur les autres.
          </p>
          <ActionForm action={saveHealthWeights} submitLabel="Enregistrer les pondérations">
            <div className="grid gap-3 sm:grid-cols-2">
              {(Object.keys(WEIGHT_LABELS) as (keyof typeof WEIGHT_LABELS)[]).map((key) => (
                <div key={key}>
                  <label className="label">{WEIGHT_LABELS[key]} (%)</label>
                  <input
                    name={key}
                    type="number"
                    min="0"
                    max="100"
                    defaultValue={weights[key]}
                    className="input"
                  />
                </div>
              ))}
            </div>
            <p className="text-xs text-zinc-500">
              Valeurs du cahier des charges : planning {DEFAULT_WEIGHTS.planning} %, budget {DEFAULT_WEIGHTS.budget} %,
              avancement {DEFAULT_WEIGHTS.progress} %, risques {DEFAULT_WEIGHTS.risks} %, indicateurs{" "}
              {DEFAULT_WEIGHTS.kpi} %, ressources {DEFAULT_WEIGHTS.resources} %.
            </p>
          </ActionForm>
        </section>

        <section className="card p-5">
          <h2 className="font-semibold text-brand-800">Seuils d’alerte</h2>
          <p className="mb-4 text-sm text-zinc-500">
            Ces seuils pilotent les notifications automatiques et la couleur des projets.
          </p>
          <ActionForm action={saveAlertSettings} submitLabel="Enregistrer les seuils">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label">Prévenir X jours avant l’échéance</label>
                <input name="dueSoonDays" type="number" min="1" max="60" defaultValue={alerts.dueSoonDays} className="input" />
              </div>
              <div>
                <label className="label">Alerte budget à partir de (%)</label>
                <input name="budgetThreshold" type="number" min="1" max="200" defaultValue={alerts.budgetThreshold} className="input" />
              </div>
              <div>
                <label className="label">Projet vert à partir d’un score de</label>
                <input name="greenFrom" type="number" min="1" max="100" defaultValue={alerts.greenFrom} className="input" />
              </div>
              <div>
                <label className="label">Projet rouge en dessous de</label>
                <input name="redBelow" type="number" min="0" max="99" defaultValue={alerts.redBelow} className="input" />
              </div>
            </div>
            <p className="text-xs text-zinc-500">
              Valeurs par défaut : {DEFAULT_ALERTS.dueSoonDays} jours, {DEFAULT_ALERTS.budgetThreshold} % du budget,
              vert à partir de {DEFAULT_ALERTS.greenFrom}, rouge en dessous de {DEFAULT_ALERTS.redBelow}.
            </p>
          </ActionForm>
        </section>

        <section className="card p-5 lg:col-span-2">
          <h2 className="font-semibold text-brand-800">Stockage des pièces jointes</h2>
          <p className="mb-4 text-sm text-zinc-500">
            Vérification à chaque affichage de cette page : le dossier doit exister et accepter l’écriture, sinon
            aucun document ne peut être déposé.
          </p>
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {[
              ["État", storage.ok ? "Opérationnel" : "Indisponible"],
              ["Message", storage.message],
              ["Dossier", storage.root],
              ["Taille maximale par fichier", `${storage.maxMb} Mo`],
              ["Formats acceptés", ALLOWED_EXTENSIONS],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 border-b border-zinc-50 py-1">
                <dt className="text-zinc-500">{label}</dt>
                <dd className="text-right font-medium break-all">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3">
            <Badge tone={storage.ok ? "green" : "red"}>
              {storage.ok ? "Téléversement disponible" : "Téléversement impossible"}
            </Badge>
          </p>
          <p className="mt-3 text-xs text-zinc-500">
            Le dossier se règle avec <code>UPLOAD_DIR</code> et la taille maximale avec <code>MAX_UPLOAD_MB</code>.
            En production, la taille est figée à la construction de l’image : reconstruire après l’avoir modifiée.
          </p>
        </section>
      </div>
    </>
  );
}
