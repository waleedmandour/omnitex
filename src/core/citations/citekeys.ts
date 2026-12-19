/**
 * Cite-key algorithm (R8.4.6): <ascii-family><year><first-title-word> in lower
 * case, ASCII-folded by a fixed table, never a locale API. Non-Latin or empty
 * family: "ref" + the first 8 hex digits of SHA-256 of the identity string.
 * Collisions get a, b, … suffixes in identity-hash order. Keys are stored in
 * omnitex.lock.json and never re-derived on re-export (P6).
 */

import type { BibFields } from "../model/ir.js";
import { asciiFold, sha256HexSync } from "../util/misc.js";

export interface CiteKeyOptions {
  /** Existing keys from omnitex.lock.json: these win verbatim (P6). */
  locked?: Record<string, string>;
}

/**
 * Assign cite keys deterministically. Items must be processed in identity-hash
 * order so collision suffixes (a, b, …) are stable across runs.
 */
export function assignCiteKeys(items: Array<{ id: string; fields: BibFields }>, opts: CiteKeyOptions = {}): Map<string, string> {
  const locked = opts.locked ?? {};
  const out = new Map<string, string>();
  const used = new Set<string>(Object.values(locked));

  // Identity-hash order: stable regardless of input order (P6).
  const ordered = [...items].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));

  for (const item of ordered) {
    const lockedKey = locked[item.id];
    if (lockedKey) {
      out.set(item.id, lockedKey);
      continue;
    }
    let base = proposeKey(item.fields);
    if (used.has(base)) {
      base = suffixFree(base, used);
    }
    used.add(base);
    out.set(item.id, base);
  }
  return out;
}

function proposeKey(fields: BibFields): string {
  const familyRaw = fields.authors[0]?.family ?? fields.authors[0]?.literal ?? "";
  const family = asciiFold(familyRaw);
  if (!family) {
    // Non-Latin or empty family: "ref" + SHA-256(identity string) prefix.
    const identityString = `${familyRaw}|${fields.year ?? ""}|${fields.title ?? ""}`;
    const h = sha256HexSync(identityString).slice(0, 8);
    return `ref${h}`;
  }
  const year = (fields.year ?? "").replace(/\D/g, "").slice(0, 4) || "";
  // first WORD of the title, folded (asciiFold drops spaces, so split first)
  const firstWord = (fields.title ?? "").replace(/^[\W_]+/, "").split(/\s+/)[0] ?? "";
  const titleWord = asciiFold(firstWord);
  return `${family}${year}${titleWord}`;
}

function suffixFree(base: string, used: Set<string>): string {
  const letters = "abcdefghijklmnopqrstuvwxyz";
  for (const l of letters) {
    const candidate = `${base}${l}`;
    if (!used.has(candidate)) return candidate;
  }
  // 27th collision on the same base — fall back to a hash suffix.
  let i = 0;
  for (;;) {
    const candidate = `${base}${sha256HexSync(`${base}:${i}`).slice(0, 4)}`;
    if (!used.has(candidate)) return candidate;
    i++;
  }
}
