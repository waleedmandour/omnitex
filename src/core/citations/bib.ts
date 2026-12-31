/**
 * refs.bib emission (R8.4.7): entries sorted by key; names as
 * "von Last, Jr, First"; organisations braced; page ranges with "--"; titles
 * in double braces by default (case preserved). Never exports abstract or
 * file. A missing field stays missing (P4). Property test: every field value
 * derives from source data (R8.4.13).
 */

import type { RefItem } from "../model/ir.js";
import { normalizePages } from "./csl.js";

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- documents the canonical field order
const FIELD_ORDER = [
  "author",
  "title",
  "journal",
  "booktitle",
  "institution",
  "school",
  "publisher",
  "address",
  "edition",
  "year",
  "month",
  "volume",
  "number",
  "pages",
  "doi",
  "pmid",
  "eprint",
  "isbn",
  "url",
  "urldate",
  "language",
  "howpublished",
  "note",
] as const;

const ENTRY_TO_FIELDS: Record<string, Array<(typeof FIELD_ORDER)[number]>> = {
  article: ["author", "title", "journal", "year", "volume", "number", "pages", "doi", "pmid", "url", "urldate", "language", "note"],
  inproceedings: ["author", "title", "booktitle", "year", "pages", "publisher", "address", "doi", "url", "note"],
  incollection: ["author", "title", "booktitle", "publisher", "address", "edition", "year", "pages", "doi", "note"],
  book: ["author", "title", "publisher", "address", "edition", "year", "isbn", "url", "note"],
  techreport: ["author", "title", "institution", "year", "number", "address", "url", "note"],
  phdthesis: ["author", "title", "school", "year", "address", "note"],
  unpublished: ["author", "title", "year", "note"],
  proceedings: ["title", "publisher", "year", "address", "isbn", "note"],
  misc: ["author", "title", "howpublished", "year", "month", "doi", "pmid", "eprint", "isbn", "url", "urldate", "note"],
};

export interface BibEmitOptions {
  /** Preserve title casing with double braces (default true; per-target override). */
  braceTitles?: boolean;
}

/** Container field name per entry type. */
function containerField(entryType: string): "journal" | "booktitle" | "institution" | "school" | null {
  switch (entryType) {
    case "article":
      return "journal";
    case "inproceedings":
    case "incollection":
      return "booktitle";
    case "techreport":
      return "institution";
    case "phdthesis":
      return "school";
    default:
      return null;
  }
}

/** Format a name as "von Last, Jr, First" (R8.4.7). */
export function formatBibAuthor(a: {
  family: string | null;
  given: string | null;
  particle: string | null;
  suffix: string | null;
  literal: string;
  organization: boolean;
}): string {
  if (a.organization) return `{${a.literal}}`;
  const von = a.particle ?? "";
  const last = (a.family ?? a.literal).trim();
  const jr = a.suffix ?? "";
  const first = a.given ?? "";
  const tidy = (s: string): string => s.replace(/\s+/g, " ").trim();
  if (!von && !jr) return tidy(`${last}, ${first}`);
  if (!jr) return tidy(`${von} ${last}, ${first}`);
  if (!von) return tidy(`${last}, ${jr}, ${first}`);
  return tidy(`${von} ${last}, ${jr}, ${first}`);
}

/**
 * Escape TeX specials in .bib field values (Phase 2 item 9): "&" and "%" at
 * minimum — an unescaped "&" terminates BibTeX field parsing mid-value and an
 * unescaped "%" comments out the rest of the line. The remaining specials
 * follow the same table as the renderer's escape layer.
 */
function escapeBibValue(v: string): string {
  const SPECIALS: Record<string, string> = {
    "%": "\\%",
    "&": "\\&",
    $: "\\$",
    "#": "\\#",
    _: "\\_",
    "{": "\\{",
    "}": "\\}",
    "^": "\\textasciicircum{}",
    "~": "\\textasciitilde{}",
    "\\": "\\textbackslash{}",
  };
  let out = "";
  for (const ch of v.replace(/\s+/g, " ").trim()) {
    out += SPECIALS[ch] ?? ch;
  }
  return out;
}

/** Emit the .bib text for a list of items, sorted by key (R8.4.7). */
export function emitRefsBib(items: RefItem[], opts: BibEmitOptions = {}): string {
  const braceTitles = opts.braceTitles ?? true;
  const sorted = [...items].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const chunks: string[] = [];
  for (const item of sorted) {
    chunks.push(renderEntry(item, braceTitles));
  }
  return chunks.join("\n\n").replace(/\s+$/, "") + "\n";
}

function renderEntry(item: RefItem, braceTitles: boolean): string {
  const f = item.fields;
  const lines: string[] = [`@${item.entryType}{${item.key},`];
  const allowed = ENTRY_TO_FIELDS[item.entryType] ?? ENTRY_TO_FIELDS.misc!;
  const emit = (name: string, value: string, wrapInBraces = false): void => {
    const escaped = escapeBibValue(value);
    // braces for case preservation wrap AFTER escaping, not before
    lines.push(`  ${name} = {${wrapInBraces ? `{${escaped}}` : escaped}},`);
  };
  if (f.authors.length > 0 && allowed.includes("author")) {
    emit("author", f.authors.map(formatBibAuthor).join(" and "));
  }
  if (f.title && allowed.includes("title")) {
    emit("title", f.title, braceTitles);
  }
  const container = containerField(item.entryType);
  if (f.container && container && allowed.includes(container)) {
    emit(container, f.container);
  }
  if (f.publisher && allowed.includes("publisher")) emit("publisher", f.publisher);
  if (f.address && allowed.includes("address")) emit("address", f.address);
  if (f.edition && allowed.includes("edition")) emit("edition", f.edition);
  if (f.year && allowed.includes("year")) emit("year", f.year);
  if (f.volume && allowed.includes("volume")) emit("volume", f.volume);
  if (f.issue && allowed.includes("number")) emit("number", f.issue);
  if (f.pages && allowed.includes("pages")) emit("pages", normalizePages(f.pages) ?? f.pages);
  if (f.doi && allowed.includes("doi")) emit("doi", f.doi);
  if (f.pmid && allowed.includes("pmid")) emit("pmid", f.pmid);
  if (f.arxiv && allowed.includes("eprint")) {
    emit("eprint", f.arxiv);
  }
  if (f.isbn && allowed.includes("isbn")) emit("isbn", f.isbn);
  if (f.url && allowed.includes("url")) emit("url", f.url);
  if (f.urldate && allowed.includes("urldate")) emit("urldate", f.urldate);
  if (f.language && allowed.includes("language")) emit("language", f.language);
  if (f.howpublished && allowed.includes("howpublished")) emit("howpublished", f.howpublished);
  if (f.note && allowed.includes("note")) emit("note", f.note);

  const last = lines[lines.length - 1]!;
  lines[lines.length - 1] = last.replace(/,\s*$/, "");
  lines.push("}");
  return lines.join("\n");
}
