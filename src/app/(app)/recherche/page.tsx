import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { requireUser } from "@/lib/auth/session";
import { MIN_QUERY_LENGTH, PER_TYPE, SEARCH_TYPES, globalSearch, searchTerms, type SearchType } from "@/lib/search";
import { Badge, EmptyState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Recherche" };

/** Repère sans accent ni casse, caractère par caractère (même longueur que le texte d'origine). */
const fold = (text: string) =>
  Array.from(text, (c) => (c.normalize("NFD")[0] ?? c).toLowerCase()).join("");

/** Met en évidence les mots recherchés, sans tenir compte des accents ni de la casse. */
function highlight(text: string, terms: string[]): ReactNode {
  const chars = Array.from(text);
  const folded = fold(text);
  const marked = new Array(chars.length).fill(false);
  for (const term of terms.map(fold)) {
    let from = 0;
    for (let i = folded.indexOf(term, from); i >= 0 && term; i = folded.indexOf(term, from)) {
      for (let k = i; k < i + term.length; k++) marked[k] = true;
      from = i + term.length;
    }
  }
  const parts: ReactNode[] = [];
  let buffer = "";
  let state = false;
  chars.forEach((c, i) => {
    if (marked[i] !== state) {
      if (buffer) parts.push(state ? <mark key={i} className="rounded bg-amber-100 px-0.5">{buffer}</mark> : buffer);
      buffer = "";
      state = marked[i];
    }
    buffer += c;
  });
  if (buffer) parts.push(state ? <mark key="end" className="rounded bg-amber-100 px-0.5">{buffer}</mark> : buffer);
  return parts;
}

export default async function SearchPage({ searchParams }: PageProps<"/recherche">) {
  // Ouverte aux externes : la recherche se limite alors à leur périmètre (SF-02).
  const user = await requireUser({ allowExternal: true });
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const type = typeof sp.type === "string" && sp.type in SEARCH_TYPES ? (sp.type as SearchType) : undefined;
  const terms = searchTerms(q);
  const tooShort = q.length > 0 && terms.join("").length < MIN_QUERY_LENGTH;

  const [overview, focused] = await Promise.all([
    q && !tooShort ? globalSearch(user, q) : Promise.resolve([]),
    q && !tooShort && type ? globalSearch(user, q, type) : Promise.resolve(null),
  ]);
  const total = overview.reduce((sum, g) => sum + g.total, 0);
  const groups = focused ?? overview;
  const link = (t?: SearchType) => `/recherche?${new URLSearchParams({ q, ...(t && { type: t }) })}`;

  return (
    <>
      <PageHeader title="Recherche" description="Projets, diligences, livrables, documents, risques, incidents, réunions et décisions auxquels vous avez accès." />

      <form action="/recherche" className="card mb-4 flex gap-3 p-4" role="search">
        {type && <input type="hidden" name="type" value={type} />}
        <input
          name="q"
          type="search"
          defaultValue={q}
          autoFocus
          placeholder="Mots recherchés (code, intitulé, description…)"
          className="input flex-1"
          aria-label="Rechercher"
          maxLength={100}
        />
        <button className="btn btn-primary">Rechercher</button>
      </form>

      {!q ? (
        <div className="card">
          <EmptyState>Saisissez au moins {MIN_QUERY_LENGTH} caractères. Les accents et majuscules sont ignorés ; plusieurs mots doivent tous figurer.</EmptyState>
        </div>
      ) : tooShort ? (
        <div className="card">
          <EmptyState>Saisissez au moins {MIN_QUERY_LENGTH} caractères.</EmptyState>
        </div>
      ) : total === 0 ? (
        <div className="card">
          <EmptyState>Aucun résultat pour « {q} » dans votre périmètre.</EmptyState>
        </div>
      ) : (
        <>
          <nav className="mb-4 flex flex-wrap gap-1 text-sm" aria-label="Types de résultats">
            <Link
              href={link()}
              className={`rounded-lg px-3 py-1.5 ${!type ? "bg-brand-100 font-semibold text-brand-800" : "text-zinc-600 hover:bg-zinc-100"}`}
            >
              Tout <span className="text-xs text-zinc-400">({total})</span>
            </Link>
            {overview.map((g) => (
              <Link
                key={g.type}
                href={link(g.type)}
                className={`rounded-lg px-3 py-1.5 ${type === g.type ? "bg-brand-100 font-semibold text-brand-800" : "text-zinc-600 hover:bg-zinc-100"}`}
              >
                {g.label} <span className="text-xs text-zinc-400">({g.total})</span>
              </Link>
            ))}
          </nav>

          <div className="space-y-6">
            {groups.map((group) => (
              <section key={group.type} className="card p-5">
                <h2 className="mb-3 font-semibold text-brand-800">
                  {group.label} <span className="text-sm font-normal text-zinc-400">({group.total})</span>
                </h2>
                {group.hits.length === 0 ? (
                  <p className="text-sm text-zinc-500">Aucun résultat de ce type.</p>
                ) : (
                  <ul className="divide-y divide-zinc-100">
                    {group.hits.map((hit) => (
                      <li key={hit.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                        <div className="min-w-0 flex-1">
                          <Link href={hit.href} className="font-medium text-brand-700 hover:underline">
                            {highlight(hit.title, terms)}
                          </Link>
                          {hit.subtitle && <p className="text-xs text-zinc-500">{highlight(hit.subtitle, terms)}</p>}
                          {hit.context && <p className="mt-1 text-sm text-zinc-600">{highlight(hit.context, terms)}</p>}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {hit.badge && <Badge tone="zinc">{hit.badge}</Badge>}
                          {hit.secondaryHref && (
                            <a href={hit.secondaryHref.href} className="btn btn-secondary px-2 py-1 text-xs">
                              {hit.secondaryHref.label}
                            </a>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {type && group.total > group.hits.length && (
                  <p className="mt-2 text-sm text-zinc-500">
                    {group.hits.length} premiers résultats affichés sur {group.total} : précisez la recherche.
                  </p>
                )}
                {!type && group.total > PER_TYPE && (
                  <Link href={link(group.type)} className="mt-2 inline-block text-sm text-brand-600 hover:underline">
                    Voir les {group.total} résultats
                  </Link>
                )}
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}
