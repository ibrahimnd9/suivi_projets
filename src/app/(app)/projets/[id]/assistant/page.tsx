import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireUser, recordAccessDenied } from "@/lib/auth/session";
import { canEditProject } from "@/lib/auth/permissions";
import { getVisibleProject } from "@/lib/projects";
import { runProjectAssistant } from "@/lib/ai/assistant";
import { EmptyState } from "@/components/ui";
import { AiBriefView } from "@/components/ai-brief-view";

export const metadata: Metadata = { title: "Assistant IA" };

export default async function AssistantPage({ params }: PageProps<"/projets/[id]/assistant">) {
  const user = await requireUser();
  const { id } = await params;
  const project = await getVisibleProject(id, user);
  if (!project) notFound();
  if (!canEditProject(user, project)) {
    await recordAccessDenied(user, "Assistant IA réservé aux responsables du projet");
    redirect(`/projets/${id}?refus=1`);
  }

  const outcome = await runProjectAssistant(user, id, "synthese-projet");

  return (
    <section className="space-y-4">
      <h2 className="text-lg font-semibold text-brand-800">Assistant IA — synthèse de la situation</h2>
      {outcome.status === "disabled" || outcome.status === "use-case-off" ? (
        <EmptyState>L’assistant IA n’est pas activé pour cet usage.</EmptyState>
      ) : outcome.status === "not-found" ? (
        <EmptyState>Projet introuvable.</EmptyState>
      ) : outcome.status === "confidential" ? (
        <EmptyState>Ce projet est confidentiel : aucune donnée n’est transmise à l’assistant IA.</EmptyState>
      ) : (
        <>
          {outcome.status === "ok" && (
            <article className="card p-6">
              <p className="mb-3 text-xs font-medium text-amber-700">
                Proposition rédigée par l’IA : relisez-la et vérifiez-la avant tout usage. Elle n’est pas enregistrée.
              </p>
              <div className="text-sm leading-relaxed whitespace-pre-line">{outcome.text}</div>
            </article>
          )}
          {outcome.status === "no-provider" && (
            <div className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
              Aucun fournisseur d’IA n’est encore branché : rien n’a été envoyé. Voici les données qui seraient transmises.
            </div>
          )}
          {outcome.status === "error" && (
            <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">L’appel a échoué : {outcome.message}</div>
          )}
          {"brief" in outcome && <AiBriefView brief={outcome.brief} open={outcome.status !== "ok"} />}
        </>
      )}
    </section>
  );
}
