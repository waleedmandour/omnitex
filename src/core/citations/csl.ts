/**
 * CSL → BibTeX mapping (R8.4.7).
 * Appendix B of the brief was not part of the uploaded plan (§8–§9 only), so
 * this mapping is defined here and pinned by tests; it follows the CSL type
 * vocabulary used by Zotero/Mendeley payloads.
 */

import type { BibFields, RefAuthor } from "../model/ir.js";
import { emptyBibFields } from "../model/ir.js";

/** CSL item type → BibTeX entry type (R8.4.7). */
export function cslTypeToEntryType(cslType: string | null | undefined): string {
  switch (cslType) {
    case "article-journal":
    case "article-magazine":
    case "article-newspaper":
    case "article":
      return "article";
    case "paper-conference":
      return "inproceedings";
    case "chapter":
    case "paper-section":
      return "incollection";
    case "book":
    case "edited-book":
    case "classic":
      return "book";
    case "report":
    case "regulation":
    case "standard":
      return "techreport";
    case "thesis":
      return "phdthesis";
    case "manuscript":
      return "unpublished";
    case "proceedings":
      return "proceedings";
    case "collection":
      return "book";
    case "entry-dictionary":
    case "entry-encyclopedia":
      return "incollection";
    case "map":
    case "figure":
    case "graphic":
    case "motion_picture":
    case "musical_score":
    case "song":
    case "broadcast":
    case "legal_case":
    case "legislation":
    case "bill":
    case "patent":
    case "personal_communication":
    case "interview":
    case "speech":
    case "webpage":
    case "post-weblog":
    case "post":
    case "dataset":
    case "software":
    case "event":
    case "hearing":
      return "misc";
    default:
      return "misc";
  }
}

/** Word b:SourceType values → BibTeX entry types (R8.4 Word sources row). */
export function wordSourceTypeToEntryType(bType: string | null | undefined): string {
  switch (bType) {
    case "JournalArticle":
      return "article";
    case "ConferenceProceedings":
      return "inproceedings";
    case "BookSection":
      return "incollection";
    case "Book":
      return "book";
    case "Report":
      return "techreport";
    case "InternetSite":
    case "ElectronicSource":
      return "misc";
    case "Patent":
      return "misc";
    case "Thesis":
      return "phdthesis";
    case "Film":
    case "SoundRecording":
    case "Art":
    case "Case":
    case "Miscellaneous":
      return "misc";
    default:
      return "misc";
  }
}

/** Normalise a DOI: lower-case, strip https://doi.org/ (R8.4.5 identity). */
export function normalizeDoi(doi: string | null | undefined): string | null {
  if (!doi) return null;
  let d = doi.trim().toLowerCase();
  d = d.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  d = d.replace(/^doi:\s*/i, "");
  d = d.replace(/^info:doi\//i, "");
  return d || null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */

interface CslDate { "date-parts"?: number[][]; raw?: string }

function cslYear(date: CslDate | undefined): string | null {
  const dp = date?.["date-parts"]?.[0]?.[0];
  if (typeof dp === "number" && dp > 0) return String(dp);
  const raw = date?.raw;
  if (typeof raw === "string") {
    const m = raw.match(/(\d{4})/);
    if (m) return m[1]!;
  }
  return null;
}

function cslAuthor(a: any): RefAuthor | null {
  if (!a || typeof a !== "object") return null;
  if (a.literal) {
    return {
      literal: String(a.literal),
      family: String(a.literal),
      given: null,
      particle: null,
      suffix: null,
      sequence: "first",
      organization: true,
    };
  }
  const particle =
    [a["non-dropping-particle"], a["dropping-particle"]].filter(Boolean).join(" ") || null;
  const suffix = a.suffix ? String(a.suffix) : null;
  const joined = [particle, a.family, a.given].filter(Boolean).join(" ");
  const literal = a.name ?? (joined || null);
  return {
    literal: literal ?? "",
    family: a.family ? String(a.family) : null,
    given: a.given ? String(a.given) : null,
    particle: particle || null,
    suffix,
    sequence: "first",
    organization: false,
  };
}

/** Map a CSL JSON itemData object to BibFields. Never invents fields. */
export function cslItemToFields(itemData: any): BibFields {
  const f = emptyBibFields();
  if (!itemData || typeof itemData !== "object") return f;
  f.type = typeof itemData.type === "string" ? itemData.type : null;
  f.title = typeof itemData.title === "string" ? itemData.title : null;
  f.doi = normalizeDoi(itemData.DOI);
  f.pmid = typeof itemData.PMID === "string" || typeof itemData.PMID === "number" ? String(itemData.PMID) : null;
  f.arxiv =
    typeof itemData.arxiv === "string"
      ? itemData.arxiv
      : typeof itemData["arxiv-id"] === "string"
        ? itemData["arxiv-id"]
        : null;
  f.isbn = typeof itemData.ISBN === "string" ? itemData.ISBN : null;
  f.year = cslYear(itemData.issued);
  f.container =
    first(itemData["container-title"]) ??
    (typeof itemData["container-title"] === "string" ? itemData["container-title"] : null);
  f.volume = strOrNull(itemData.volume);
  f.issue = strOrNull(itemData.issue);
  f.pages = normalizePages(itemData.page);
  f.publisher = strOrNull(itemData.publisher);
  f.address = strOrNull(itemData["publisher-place"]);
  f.edition = strOrNull(itemData.edition);
  f.url = strOrNull(itemData.URL);
  f.language = strOrNull(itemData.language);
  f.urldate = cslYear(itemData.accessed);
  if (Array.isArray(itemData.author)) {
    f.authors = itemData.author.map(cslAuthor).filter((a: RefAuthor | null): a is RefAuthor => a !== null);
  }
  f.note = strOrNull(itemData.note);
  return f;
}

function first(v: unknown): string | null {
  if (Array.isArray(v) && typeof v[0] === "string") return v[0];
  return null;
}

function strOrNull(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

/** Page ranges use BibTeX double dash (R8.4.7). */
export function normalizePages(pages: unknown): string | null {
  const s = strOrNull(pages);
  if (!s) return null;
  const single = s.replace(/\s*[-–]+\s*/g, "-");
  return single.replace(/-/g, "--");
}
