/**
 * Checklist search. Birders type fragments ("fisc", "cape tea", "lanius"), so
 * we match every typed word against the names, ignoring case, hyphens,
 * apostrophes and accents, then rank:
 *   whole name starts with query  >  every word starts a word  >  contains.
 *
 * `by` picks which names count: the common name (and its "Kingfisher,
 * Malachite" index form), the scientific name, or both.
 *
 * The world list uses eBird's names, so a bird can carry local names too
 * ("Cape Turtle Dove" for Ring-necked Dove). They count as common names.
 */

export interface SearchableBird {
  displayName: string;
  alphabeticalName: string;
  scientificName: string;
  /** other common names the bird is known by locally */
  aliases?: string[];
}

export type SearchBy = "common" | "scientific" | "any";

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    // "Abert's" is typed "aberts"
    .replace(/['’]/g, "")
    .replace(/[^a-z\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

interface Field {
  names: string[];
  words: string[];
}

const field = (names: string[]): Field => {
  const folded = names.map(fold);
  return { names: folded, words: folded.flatMap((n) => n.split(" ")) };
};

/** Precompute once per bird list — search runs on every keystroke. */
export function indexBirds<T extends SearchableBird>(birds: T[]) {
  return birds.map((bird) => {
    const common = field([bird.displayName, bird.alphabeticalName, ...(bird.aliases ?? [])]);
    const scientific = field([bird.scientificName]);
    const any: Field = { names: [...common.names, ...scientific.names], words: [...common.words, ...scientific.words] };
    return { bird, common, scientific, any };
  });
}

export function searchBirds<T extends SearchableBird>(
  index: ReturnType<typeof indexBirds<T>>,
  query: string,
  limit = 40,
  by: SearchBy = "any"
): T[] {
  const q = fold(query);
  if (!q) return [];
  const terms = q.split(" ");

  const scored: { bird: T; score: number }[] = [];
  for (const entry of index) {
    const { names, words } = entry[by];
    let score: number;
    if (names.some((n) => n.startsWith(q))) score = 0;
    else if (terms.every((t) => words.some((w) => w.startsWith(t)))) score = 1;
    else if (terms.every((t) => names.some((n) => n.includes(t)))) score = 2;
    else continue;
    scored.push({ bird: entry.bird, score });
  }

  const label = (b: T) => (by === "scientific" ? b.scientificName : b.displayName);
  return scored
    .sort((a, b) => a.score - b.score || label(a.bird).localeCompare(label(b.bird)))
    .slice(0, limit)
    .map((s) => s.bird);
}

/**
 * The local name that explains a match, if the bird's own name doesn't:
 * typing "cape turtle" finds Ring-necked Dove, and this returns
 * "Cape Turtle (Ring-necked) Dove" to show beside it.
 */
export function matchedAlias(bird: SearchableBird, query: string): string | null {
  const terms = fold(query).split(" ").filter(Boolean);
  if (terms.length === 0 || !bird.aliases?.length) return null;
  const hits = (name: string) => {
    const words = fold(name).split(" ");
    return terms.every((t) => words.some((w) => w.startsWith(t)) || fold(name).includes(t));
  };
  if (hits(bird.displayName) || hits(bird.alphabeticalName)) return null;
  return bird.aliases.find(hits) ?? null;
}
