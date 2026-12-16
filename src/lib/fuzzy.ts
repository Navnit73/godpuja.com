// Shared (client + server safe). Typo and spelling tolerance for search (PRD v1.1 §20 Phase 3 "advanced search").
// No dependencies: a bounded edit distance and a small list of common Indian-English spelling variants.

/** Spellings people use for the same thing; the first is only a label, any member can match another. */
export const SPELLING_GROUPS: readonly (readonly string[])[] = [
  ["pooja", "puja", "pujan", "poojan"], ["aarti", "arti", "aarthi", "arati", "aarati"], ["ganesh", "ganesha", "ganpati", "ganapati", "vinayak", "vinayaka", "ganesa"],
  ["shiva", "shiv", "mahadev", "shankar", "bholenath"], ["lakshmi", "laxmi", "lakshmee", "laxmee"], ["krishna", "krishn", "krsna", "kanha", "kanhaiya"],
  ["hanuman", "bajrang", "bajrangbali", "anjaneya", "maruti"], ["durga", "durgaa", "ambe", "amba"], ["saraswati", "sarasvati", "saraswathi"],
  ["vishnu", "narayan", "narayana"], ["ram", "rama", "shriram", "raam"], ["mandir", "temple", "kovil"], ["diya", "deepak", "diyas", "deep", "deepam"],
  ["mala", "maala", "japa"], ["chalisa", "chaalisa"], ["mantra", "mantr", "mantram"], ["havan", "hawan", "homa", "homam"], ["agarbatti", "agarbathi", "incense"],
  ["kumkum", "kumkuma", "sindoor", "sindur"], ["rudraksha", "rudraksh", "rudrakash"], ["satyanarayan", "satyanarayana", "satya narayan"],
];
const GROUP_OF = new Map<string, readonly string[]>(SPELLING_GROUPS.flatMap((g) => g.map((w) => [w, g] as const)));
export const spellingVariants = (word: string) => GROUP_OF.get(word.toLowerCase()) ?? [word.toLowerCase()];

/** Levenshtein distance with transpositions, stopping early once it exceeds `max` (returns max + 1). */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2: number[] = [], prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2.splice(0, prev2.length, ...prev);
    prev.splice(0, prev.length, ...cur);
  }
  return prev[b.length];
}

/** Words of a query, lowercased; anything that is not a letter or digit separates words (works for Devanagari too). */
export const queryWords = (q: string) => q.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
const allowed = (len: number) => (len <= 3 ? 0 : len <= 5 ? 1 : 2);

/**
 * Best correction of `q` against the words the site actually uses (`vocabulary`), or null if every word is known or
 * nothing close exists. Known spelling variants are tried first ("laxmi" -> "lakshmi" when only "lakshmi" is used),
 * then the nearest word within 1 edit (4–5 letters) or 2 edits (6+); ties go to the more frequent word.
 */
export function correctQuery(q: string, vocabulary: ReadonlyMap<string, number>): string | null {
  const words = queryWords(q);
  if (!words.length) return null;
  let changed = false;
  const out = words.map((w) => {
    if (vocabulary.has(w) || /^\d+$/.test(w)) return w;
    const variant = spellingVariants(w).find((v) => vocabulary.has(v));
    if (variant) { changed = true; return variant; }
    const max = allowed(w.length);
    if (!max) return w;
    let best: { word: string; d: number; n: number } | null = null;
    for (const [cand, n] of vocabulary) {
      if (Math.abs(cand.length - w.length) > max || cand[0] !== w[0] && max < 2) continue;
      const d = editDistance(w, cand, max);
      if (d <= max && (!best || d < best.d || (d === best.d && n > best.n))) best = { word: cand, d, n };
    }
    if (best) { changed = true; return best.word; }
    return w;
  });
  return changed ? out.join(" ") : null;
}
