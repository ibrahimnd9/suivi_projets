import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { guidesFor } from "@/lib/help/audience";
import { GUIDES } from "@/lib/help/guides";
import { PageHeader } from "@/components/ui";

export async function generateMetadata({ params }: PageProps<"/aide/[guide]">): Promise<Metadata> {
  const { guide } = await params;
  return { title: GUIDES.find((g) => g.slug === guide)?.title ?? "Aide" };
}

export default async function GuidePage({ params }: PageProps<"/aide/[guide]">) {
  const user = await requireUser({ allowExternal: true });
  const { guide: slug } = await params;
  const { guides } = await guidesFor(user);
  const guide = guides.find((g) => g.slug === slug);
  if (!guide) notFound();

  return (
    <>
      <PageHeader title={guide.title} description={guide.summary} actions={<Link href="/aide" className="btn btn-secondary">Tous les guides</Link>} />
      <div className="grid gap-6 lg:grid-cols-[14rem_1fr]">
        <nav aria-label="Sommaire" className="card h-fit p-4 text-sm lg:sticky lg:top-6">
          <p className="mb-2 font-semibold text-brand-800">Sommaire</p>
          <ol className="space-y-1">
            {guide.sections.map((s) => (
              <li key={s.id}>
                <a href={`#${s.id}`} className="text-brand-700 hover:underline">{s.title}</a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="space-y-6">
          {guide.sections.map((s) => (
            <section key={s.id} id={s.id} className="card scroll-mt-6 p-6">
              <h2 className="mb-3 text-lg font-semibold text-brand-800">{s.title}</h2>
              <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-zinc-800">
                {s.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              {s.tip && <p className="mt-4 rounded-lg bg-brand-100 px-4 py-3 text-sm text-brand-800">{s.tip}</p>}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
