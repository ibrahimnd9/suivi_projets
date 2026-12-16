/**
 * Ordonnancement hiérarchique (SF-05).
 *
 * Le rang (`sortOrder`) est attribué par pas de 10 à la création et renuméroté à chaque
 * réordonnancement. À rang égal (données antérieures), le tri retombe sur un tri naturel du
 * libellé : « Phase 2 » avant « Phase 10 », sans tenir compte des accents ni de la casse.
 */
export const SORT_STEP = 10;

const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });

export const naturalCompare = (a: string, b: string) => collator.compare(a, b);

/** Ordre d'affichage entre éléments frères : rang, puis libellé en tri naturel. */
export function compareSiblings(a: { sortOrder: number; name: string }, b: { sortOrder: number; name: string }) {
  return a.sortOrder - b.sortOrder || naturalCompare(a.name, b.name);
}
