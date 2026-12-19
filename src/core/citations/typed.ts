/**
 * Typed-citation scanning (R8.4.12): bracketed numerals and author–year
 * patterns in plain text. Heuristic by nature — preflight reports them at low
 * confidence and the report tells the author to verify (R8.2.1).
 */

export interface TypedCitation {
  kind: "bracket-num" | "author-year";
  renderedText: string;
  /** For bracket-num: the individual numbers expanded (e.g. [1-3] → 1,2,3). */
  numbers: number[];
  /** For author-year. */
  families: string[];
  years: string[];
  offset: number;
}

/** Matches [1], [1,2], [1–3], [1, 4-7]. */
const BRACKET_RE = /\[(\d{1,4}(?:\s*[,\u2013\u2014-]\s*\d{1,4})*)\]/g;
const RANGE_RE = /(\d{1,4})\s*[\u2013\u2014-]\s*(\d{1,4})/;

/** Matches (Smith, 2020), (Smith and Jones, 2020), (Smith et al., 2020a). */
const AUTHOR_YEAR_RE =
  /\(\s*([A-Z][\p{L}'’.]+(?:\s+(?:and|&|et\s+al\.?)\s*[A-Z]?[\p{L}'’.]*)*),\s*(\d{4}[a-z]?)\s*\)/gu;

export function scanTypedCitations(text: string): TypedCitation[] {
  const out: TypedCitation[] = [];
  for (const m of text.matchAll(BRACKET_RE)) {
    const raw = m[1]!;
    const numbers: number[] = [];
    for (const part of raw.split(",")) {
      const p = part.trim();
      const range = p.match(RANGE_RE);
      if (range) {
        const a = Number(range[1]);
        const b = Number(range[2]);
        if (Number.isFinite(a) && Number.isFinite(b) && b >= a && b - a <= 50) {
          for (let n = a; n <= b; n++) numbers.push(n);
          continue;
        }
      }
      const n = Number(p);
      if (Number.isInteger(n) && n >= 1 && n <= 9999) numbers.push(n);
    }
    if (numbers.length === 0) continue;
    out.push({
      kind: "bracket-num",
      renderedText: m[0],
      numbers,
      families: [],
      years: [],
      offset: m.index ?? 0,
    });
  }
  // simple author–year: "(Smith, 2020)", "(Jones and Kumar, 2021)"
  for (const m of text.matchAll(AUTHOR_YEAR_RE)) {
    const families = m[1]!
      .split(/\s+(?:and|&)\s+|\s+et\s+al\.?\s*/)
      .map((s) => s.replace(/\s+et\s+al\.?$/, "").trim())
      .filter((s) => /^[\p{Lu}]/u.test(s));
    const years = (m[2] ?? "").split(/[,;]\s*/).map((s) => s.trim()).filter((s) => /^\d{4}/.test(s));
    if (families.length === 0 || years.length === 0) continue;
    out.push({
      kind: "author-year",
      renderedText: m[0],
      numbers: [],
      families,
      years,
      offset: m.index ?? 0,
    });
  }
  // compound author–year: "(A, 2020; B et al., 2019)" — parse per segment
  const compoundRe = /\(\s*([A-Z][^()]*?\d{4}[a-z]?)\s*\)/gu;
  for (const m of text.matchAll(compoundRe)) {
    const inner = m[1]!;
    if (!inner.includes(";") && !inner.includes("；")) continue;
    const families: string[] = [];
    const years: string[] = [];
    let valid = true;
    for (const seg of inner.split(/\s*[;；]\s*/)) {
      const sm = seg.match(/^(.+?),\s*(\d{4}[a-z]?)$/);
      if (!sm) {
        valid = false;
        break;
      }
      families.push(...sm[1]!.split(/\s+(?:and|&)\s+|\s+et\s+al\.?\s*/).map((x) => x.trim()).filter((x) => /^\p{Lu}/u.test(x)));
      years.push(sm[2]!);
    }
    if (!valid || families.length === 0 || years.length === 0) continue;
    out.push({
      kind: "author-year",
      renderedText: m[0],
      numbers: [],
      families,
      years,
      offset: m.index ?? 0,
    });
  }
  // keep document order
  return out.sort((a, b) => a.offset - b.offset);
}

/**
 * Link typed citations to parsed reference-list entries (R8.4.12):
 * bracket numbers → list position; author-year → family+year match.
 */
export function linkTypedCitation(
  typed: TypedCitation,
  entries: Array<{ fields: { authors: Array<{ family: string | null; literal: string }>; year: string | null } }>,
): number[] | null {
  const matched: number[] = [];
  if (typed.kind === "bracket-num") {
    for (const n of typed.numbers) {
      const idx = n - 1;
      if (idx >= 0 && idx < entries.length) matched.push(idx);
    }
    return matched.length === typed.numbers.length && matched.length > 0 ? matched : null;
  }
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i]!;
    const fam = (e.fields.authors[0]?.family ?? e.fields.authors[0]?.literal ?? "").toLowerCase();
    for (const family of typed.families) {
      for (const year of typed.years) {
        const f = family.toLowerCase();
        if (fam && (fam === f || fam.endsWith(f) || f.endsWith(fam)) && e.fields.year === year.replace(/[a-z]$/, "")) {
          if (!matched.includes(i)) matched.push(i);
        }
      }
    }
  }
  return matched.length > 0 ? matched : null;
}
