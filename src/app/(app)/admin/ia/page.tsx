import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requirePermission } from "@/lib/auth/session";
import { AI_USE_CASES, getAiSettings } from "@/lib/ai/settings";
import { AI_PROVIDERS, aiProvider } from "@/lib/ai/providers";
import { BRIEF_FIELDS, EXCLUDED_DATA } from "@/lib/ai/project-brief";
import { runProjectAssistant } from "@/lib/ai/assistant";
import { Badge, EmptyState, PageHeader } from "@/components/ui";
import { ActionForm } from "@/components/action-form";
import { AiBriefView } from "@/components/ai-brief-view";
import { saveAiSettingsAction } from "./actions";

export const metadata: Metadata = { title: "Assistant IA" };

export default async function AdminAiPage({ searchParams }: PageProps<"/admin/ia">) {
  const user = await requirePermission("admin.referentiels");
  const sp = await searchParams;
  const previewId = typeof sp.apercu === "string" ? sp.apercu : "";
  const [settings, projects] = await Promise.all([
    getAiSettings(),
    db.project.findMany({ orderBy: { code: "asc" }, select: { id: true, code: true, name: true, confidential: true } }),
  ]);
  const provider = aiProvider(settings.provider);
  const preview = previewId ? await runProjectAssistant(user, previewId, "synthese-projet", { preview: true }) : null;

  return (
    <>
      <PageHeader
        title="Assistant IA"
        description="Désactivé par défaut. L’IA propose, une personne relit et décide : rien n’est enregistré automatiquement. Chaque usage est tracé dans le journal, sans son contenu."
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="mb-3 font-semibold text-brand-800">Réglages</h2>
          <ActionForm action={saveAiSettingsAction}>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="enabled" defaultChecked={settings.enabled} className="accent-brand-600" />
              Activer l’assistant IA
            </label>
            <div>
              <label className="label">Fournisseur</label>
              <select name="provider" defaultValue={settings.provider} className="input">
                {AI_PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-zinc-500">
                {provider.dataLocation} Le choix du service (en ligne ou hébergé en interne) reste à arrêter par la direction ; il sera branché ensuite.
              </p>
            </div>
            <fieldset>
              <legend className="label">Usages autorisés</legend>
              {Object.entries(AI_USE_CASES).map(([id, label]) => (
                <label key={id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="useCases" value={id} defaultChecked={settings.useCases.includes(id as keyof typeof AI_USE_CASES)} className="accent-brand-600" />
                  {label}
                </label>
              ))}
            </fieldset>
          </ActionForm>
          <p className="mt-4 text-sm">
            État :{" "}
            {settings.enabled ? (
              provider.available() ? <Badge tone="green">Actif</Badge> : <Badge tone="amber">Activé, sans fournisseur : aperçu des données seulement</Badge>
            ) : (
              <Badge tone="zinc">Désactivé</Badge>
            )}
          </p>
        </section>

        <section className="card p-5 text-sm">
          <h2 className="mb-3 font-semibold text-brand-800">Garde-fous appliqués</h2>
          <p className="mb-1 font-medium">Seules ces données peuvent être transmises :</p>
          <ul className="mb-3 list-disc space-y-1 pl-5">{BRIEF_FIELDS.map((f) => <li key={f}>{f}</li>)}</ul>
          <p className="mb-1 font-medium">Ne sont jamais transmis :</p>
          <ul className="mb-3 list-disc space-y-1 pl-5">{EXCLUDED_DATA.map((f) => <li key={f}>{f}</li>)}</ul>
          <p className="text-zinc-600">
            Les personnes sont désignées par leur rôle sur le projet. L’assistant est réservé aux responsables du projet ; un projet se marque confidentiel dans son onglet Informations.
          </p>
        </section>
      </div>

      <section className="mt-6 space-y-4">
        <div className="card p-5">
          <h2 className="mb-1 font-semibold text-brand-800">Aperçu des données transmises</h2>
          <p className="mb-3 text-sm text-zinc-500">Pour vérifier, projet par projet, ce qui sortirait de la plateforme. Rien n’est envoyé.</p>
          <form className="flex flex-wrap gap-2">
            <select name="apercu" defaultValue={previewId} className="input w-auto">
              <option value="">Choisir un projet…</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.code} — {p.name}{p.confidential ? " (confidentiel)" : ""}</option>
              ))}
            </select>
            <button className="btn btn-secondary">Afficher</button>
          </form>
        </div>
        {preview?.status === "confidential" && <EmptyState>Projet confidentiel : aucune donnée ne serait transmise.</EmptyState>}
        {preview && "brief" in preview && preview.status !== "confidential" && <AiBriefView brief={preview.brief} open />}
      </section>
    </>
  );
}
