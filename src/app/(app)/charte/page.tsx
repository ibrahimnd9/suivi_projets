import type { Metadata } from "next";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/auth/session";
import { latestCharter } from "@/lib/charter";
import { EmptyState, PageHeader, formatDate, formatDateTime } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { acceptCharter } from "./actions";

export const metadata: Metadata = { title: "Charte d’utilisation" };

export default async function CharterPage() {
  const user = await requireUser({ allowExternal: true, allowPendingCharter: true });
  const charter = await latestCharter();
  const acceptance = charter
    ? await db.charterAcceptance.findUnique({ where: { charterId_userId: { charterId: charter.id, userId: user.id } } })
    : null;

  if (!charter) {
    return (
      <>
        <PageHeader title="Charte d’utilisation" />
        <EmptyState>Aucune charte n’a encore été publiée.</EmptyState>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={charter.title}
        description={`Version ${charter.version} · publiée le ${formatDate(charter.publishedAt)}`}
      />
      {!acceptance && (
        <div className="mb-4 rounded-lg bg-brand-100 px-4 py-3 text-sm text-brand-800">
          {charter.version > 1
            ? "La charte d’utilisation a changé. Lisez la nouvelle version et acceptez-la pour continuer."
            : "Avant d’utiliser la plateforme, lisez la charte d’utilisation et acceptez-la."}
        </div>
      )}
      <article className="card mb-6 max-w-3xl p-6 text-sm leading-relaxed whitespace-pre-line text-zinc-800">
        {charter.content}
      </article>
      {acceptance ? (
        <p className="text-sm text-zinc-600">Vous avez accepté cette version le {formatDateTime(acceptance.acceptedAt)}.</p>
      ) : (
        <form action={acceptCharter.bind(null, charter.id)}>
          <SubmitButton pendingLabel="Enregistrement…">J’ai lu la charte et je l’accepte</SubmitButton>
        </form>
      )}
    </>
  );
}
