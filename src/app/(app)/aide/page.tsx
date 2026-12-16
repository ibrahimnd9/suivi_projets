import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { guidesFor } from "@/lib/help/audience";
import { Badge, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Aide et formation" };

export default async function HelpPage() {
  const user = await requireUser({ allowExternal: true });
  const { guides, recommended } = await guidesFor(user);
  const sorted = [...guides].sort((a, b) => Number(recommended.has(b.slug)) - Number(recommended.has(a.slug)));

  return (
    <>
      <PageHeader
        title="Aide et formation"
        description="Guides pas à pas, adaptés à votre rôle. Le bouton « ? » de chaque écran ouvre directement la partie utile."
        actions={<Link href="/aide/nouveautes" className="btn btn-secondary">Nouveautés</Link>}
      />
      <div className="grid gap-4 md:grid-cols-2">
        {sorted.map((g) => (
          <Link key={g.slug} href={`/aide/${g.slug}`} className="card block p-5 hover:ring-2 hover:ring-brand-200">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h2 className="font-semibold text-brand-800">{g.title}</h2>
              {recommended.has(g.slug) && <Badge tone="brand">Recommandé pour vous</Badge>}
            </div>
            <p className="text-sm text-zinc-600">{g.summary}</p>
            <p className="mt-2 text-xs text-zinc-500">{g.sections.map((s) => s.title).join(" · ")}</p>
          </Link>
        ))}
      </div>
    </>
  );
}
