import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { isExternal } from "@/lib/auth/permissions";
import { RELEASE_NOTES } from "@/lib/help/guides";
import { PageHeader, formatDate } from "@/components/ui";

export const metadata: Metadata = { title: "Nouveautés" };

export default async function ReleaseNotesPage() {
  const user = await requireUser({ allowExternal: true });
  const audience = isExternal(user) ? "externe" : "interne";
  const notes = RELEASE_NOTES.filter((n) => n.audience === "tous" || n.audience === audience);

  return (
    <>
      <PageHeader title="Nouveautés" actions={<Link href="/aide" className="btn btn-secondary">Aide</Link>} />
      <div className="max-w-3xl space-y-4">
        {notes.map((n) => (
          <section key={n.title} className="card p-5">
            <p className="text-xs text-zinc-500">{formatDate(new Date(`${n.date}T12:00:00Z`))}</p>
            <h2 className="mb-2 font-semibold text-brand-800">{n.title}</h2>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {n.items.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
