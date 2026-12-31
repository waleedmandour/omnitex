/**
 * Reference identity and merging (R8.4.5).
 *
 * Identity precedence: DOI (lower-case, strip https://doi.org/), then PMID,
 * arXiv id, ISBN, then normalised first-author family + year + first 40
 * normalised title characters. Only EXACT identity merges. Fuzzy
 * near-duplicates are listed for the user, never merged silently. On
 * conflicting field values keep the richer record and list the alternatives.
 */

import type { BibFields, RefItem } from "../model/ir.js";
import { normalizeDoi } from "./csl.js";
import { nfc } from "../util/misc.js";

export function bibIdentity(fields: BibFields): string {
  const doi = normalizeDoi(fields.doi);
  if (doi) return `doi:${doi}`;
  if (fields.pmid) return `pmid:${fields.pmid.trim().toLowerCase()}`;
  if (fields.arxiv) return `arxiv:${fields.arxiv.trim().toLowerCase()}`;
  if (fields.isbn) return `isbn:${fields.isbn.replace(/[^0-9xX]/g, "").toLowerCase()}`;
  const family = fields.authors[0]?.family ?? fields.authors[0]?.literal ?? "";
  const normFamily = nfc(family).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  const title = nfc(fields.title ?? "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 40);
  return `text:${normFamily}|${fields.year ?? ""}|${title}`;
}

export interface IdentityMergeResult {
  /** Merged items keyed by identity id. */
  items: Map<string, RefItem>;
  /** Near-duplicate groups listed for the user, never merged. */
  nearDuplicates: Array<{ a: string; b: string; reason: string }>;
}

/** Field "richness": more non-null fields wins (R8.4.5). */
function fieldCount(f: BibFields): number {
  let n = 0;
  if (f.title) n++;
  if (f.doi) n++;
  if (f.pmid) n++;
  if (f.arxiv) n++;
  if (f.isbn) n++;
  if (f.year) n++;
  if (f.container) n++;
  if (f.volume) n++;
  if (f.issue) n++;
  if (f.pages) n++;
  if (f.publisher) n++;
  if (f.address) n++;
  if (f.url) n++;
  if (f.language) n++;
  n += f.authors.length;
  return n;
}

/** Merge an item list by identity, keeping the richer record on conflicts. */
export function mergeByIdentity(items: RefItem[]): IdentityMergeResult {
  const out = new Map<string, RefItem>();
  const nearDuplicates: IdentityMergeResult["nearDuplicates"] = [];

  for (const item of items) {
    const id = bibIdentity(item.fields);
    const existing = out.get(id);
    if (!existing) {
      out.set(id, { ...item, id, mergeNotes: [...item.mergeNotes] });
      continue;
    }
    // Exact identity merge: keep the richer record, note the alternatives.
    const richer = fieldCount(item.fields) > fieldCount(existing.fields) ? item : existing;
    const other = richer === item ? existing : item;
    const merged: RefItem = {
      ...richer,
      // callers build items with id:"" — the merged record must carry the
      // identity id under which it is stored (Phase 1 item 3), otherwise
      // citations of this work can never resolve to a cite key.
      id,
      mergeNotes: [
        ...richer.mergeNotes,
        `merged with an ${other.family} record with fewer fields; alternatives preserved in the conversion report`,
      ],
      confidence: Math.max(richer.confidence, other.confidence),
      // edited citation wins (R8.4.3): the author's own edits are evidence
      editedCitation: richer.editedCitation || other.editedCitation,
    };
    out.set(id, merged);
  }

  // Fuzzy near-duplicates: same family+year+similar title, different identity.
  const all = [...out.values()];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i]!;
      const b = all[j]!;
      const fa = a.fields;
      const fb = b.fields;
      const famA = (fa.authors[0]?.family ?? fa.authors[0]?.literal ?? "").toLowerCase();
      const famB = (fb.authors[0]?.family ?? fb.authors[0]?.literal ?? "").toLowerCase();
      if (famA && famA === famB && fa.year && fa.year === fb.year) {
        const ta = (fa.title ?? "").toLowerCase();
        const tb = (fb.title ?? "").toLowerCase();
        if (ta && tb && (ta.includes(tb) || tb.includes(ta))) {
          nearDuplicates.push({
            a: a.key,
            b: b.key,
            reason: `same first author (${famA}) and year ${fa.year} with overlapping titles`,
          });
        }
      }
    }
  }
  return { items: out, nearDuplicates };
}

/** Group soft key for near-duplicate detection used by the review UI. */
export function softIdentityKey(fields: BibFields): string {
  const family = (fields.authors[0]?.family ?? fields.authors[0]?.literal ?? "").toLowerCase();
  return `${family}|${fields.year ?? ""}`;
}
