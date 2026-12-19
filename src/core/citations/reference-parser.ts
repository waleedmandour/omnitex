/**
 * Plain-text reference-list parsing (R8.4.12): rule-based parsers for the
 * common styles, confidence-tagged, verbatim fallback into @misc/howpublished.
 * Every parsed field value must be a substring (modulo whitespace runs and the
 * punctuation the pattern consumed) of the source line — enforced by
 * tests/property/bib-derivation.test.ts (R8.4.13).
 */

import type { BibFields, RefAuthor } from "../model/ir.js";
import { emptyBibFields } from "../model/ir.js";
import { normalizeDoi, normalizePages } from "./csl.js";

export type RefParseMethod = "apa" | "ieee" | "vancouver" | "elsevier-num" | "mla" | "verbatim";

export interface ParsedReference {
  fields: BibFields;
  confidence: number;
  method: RefParseMethod;
}

/** Entry-point: parse one reference-list paragraph. */
export function parseReferenceLine(raw: string): ParsedReference {
  const text = raw.replace(/\s+/g, " ").trim();
  if (text === "") {
    return { fields: emptyBibFields(), confidence: 0, method: "verbatim" };
  }
  const tried: ParsedReference[] = [];
  const ieee = tryIeee(text);
  if (ieee) tried.push(ieee);
  const vancouver = tryVancouver(text);
  if (vancouver) tried.push(vancouver);
  const elsevier = tryElsevier(text);
  if (elsevier) tried.push(elsevier);
  const apa = tryApa(text);
  if (apa) tried.push(apa);
  // pick the most confident parse
  tried.sort((a, b) => b.confidence - a.confidence);
  if (tried[0] && tried[0].confidence >= 0.5) return tried[0];
  return {
    fields: {
      ...emptyBibFields(),
      type: null,
      howpublished: text,
      note: null,
    },
    confidence: 0.3,
    method: "verbatim",
  };
}

/* ------------------------------------------------------------------ IEEE -- */

function tryIeee(text: string): ParsedReference | null {
  // [1] A. Author, B. Author, "Title," Journal, vol. 12, no. 3, pp. 45-67, 2020.
  const m = text.match(
    /^(?:\[(\d{1,4})\]\s*)?(.{2,200}?)\s*[,.]?\s*["“]([^"”]{4,300})[,”."”\s]+([^.]{4,200}?)[,.]?\s+(?:vol\.\s*([\dIVXivx]+)[,.]?\s*)?(?:no\.\s*([\dIVXivx]+)[,.]?\s*)?(?:pp\.\s*([\d\u2013-]+(?:\s*[,-–]\s*[\d]+)?)[,.]?\s*)?(\d{4})[).\s]*$/,
  );
  if (!m) return null;
  const authorsPart = m[2]!;
  const title = m[3]!;
  const container = m[4]!;
  if (!/^[\p{Lu}\p{Lt}]/u.test(title)) return null;
  const fields = emptyBibFields();
  fields.type = "article-journal";
  fields.title = title.replace(/,\s*$/, "").trim();
  fields.container = container.replace(/,\s*$/, "").trim();
  fields.volume = m[5]?.replace(/[.,]$/, "") ?? null;
  fields.issue = m[6]?.replace(/[.,]$/, "") ?? null;
  fields.pages = m[7] ? normalizePages(m[7]) : null;
  fields.year = m[8]!;
  fields.authors = parseIeeeAuthors(authorsPart);
  if (fields.authors.length === 0) return null;
  fields.doi = extractDoi(text);
  fields.url = extractUrl(text);
  return { fields, confidence: 0.65, method: "ieee" };
}

function parseIeeeAuthors(part: string): RefAuthor[] {
  const names = splitAuthors(part);
  const out: RefAuthor[] = [];
  for (const n of names) {
    const clean = n.replace(/[.,]+$/, "").trim();
    if (!clean) continue;
    // "F. M. Last" → given initials + family
    const tokens = clean.split(/\s+/);
    let family = "";
    let given = "";
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i]!;
      if (i < tokens.length - 1 && (/^[\p{Lu}]\.?$/u.test(t) || /^[\p{Lu}]\.-$/u.test(t))) {
        given += (given ? " " : "") + t.replace(/\.$/, "");
      } else {
        family = tokens.slice(i).join(" ");
        break;
      }
    }
    if (!family) family = clean;
    out.push({
      literal: clean,
      family,
      given: given || null,
      particle: null,
      suffix: null,
      sequence: out.length === 0 ? "first" : "additional",
      organization: false,
    });
  }
  return out;
}

function splitAuthors(part: string): string[] {
  // split on ", and ", " and ", ",", "&" — conservative
  return part
    .split(/\s*,\s*(?:and\s+)?|\s+and\s+|\s*&\s*/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/* ------------------------------------------------------------- Vancouver -- */

function tryVancouver(text: string): ParsedReference | null {
  // 1. Author AB, Author CD. Title. Journal. 2020;12(3):45-67. doi:...
  const m = text.match(
    /^(?:\d{1,4}[.)]\s*)?(.{2,200}?)\.\s+([^.]{4,300}?)\.\s+([^.]{2,200}?)\.\s+(\d{4});([\dIVXivx]+)\s*\(([\dIVXivx]+)\):([\d\u2013-]+)\.?/,
  );
  if (!m) return null;
  const fields = emptyBibFields();
  fields.type = "article-journal";
  fields.authors = parseVancouverAuthors(m[1]!);
  fields.title = m[2]!.trim();
  fields.container = m[3]!.trim();
  fields.year = m[4]!;
  fields.volume = m[5]!;
  fields.issue = m[6]!;
  fields.pages = normalizePages(m[7]);
  fields.doi = extractDoi(text);
  fields.url = extractUrl(text);
  if (fields.authors.length === 0 || !fields.title) return null;
  return { fields, confidence: 0.65, method: "vancouver" };
}

function parseVancouverAuthors(part: string): RefAuthor[] {
  const names = part.split(/,\s*/).map((s) => s.trim()).filter(Boolean);
  const out: RefAuthor[] = [];
  for (const n of names) {
    const m = n.match(/^([\p{Lu}][\p{L}'’-]*(?:\s[\p{Lu}][\p{L}'’-]*)*)\s+((?:[\p{Lu}]\.\s*)+)$/u);
    if (m) {
      out.push({
        literal: n,
        family: m[1]!,
        given: m[2]!.trim().replace(/\.\s*/g, " ").trim(),
        particle: null,
        suffix: null,
        sequence: out.length === 0 ? "first" : "additional",
        organization: false,
      });
    } else {
      out.push({
        literal: n,
        family: n,
        given: null,
        particle: null,
        suffix: null,
        sequence: out.length === 0 ? "first" : "additional",
        organization: false,
      });
    }
  }
  return out;
}

/* ----------------------------------------------------------- Elsevier num -- */

function tryElsevier(text: string): ParsedReference | null {
  // 1. A. Author, B. Author, Title, Journal 12 (2020) 45-67.
  const m = text.match(
    /^(?:\d{1,4}[.)]\s*)?((?:[A-Z][\p{L}'’.*-]*\s[AB]\.)[\s\S]{0,180}?)\.\s+([\p{Lu}][^.]{3,300}?),\s+([^.]{2,200}?)\s+([\dIVXivx]+)\s*\((\d{4})\)\s*([\d\u2013-]+)\.?/u,
  );
  if (!m) return null;
  const fields = emptyBibFields();
  fields.type = "article-journal";
  fields.authors = parseIeeeAuthors(m[1]!);
  fields.title = m[2]!.trim();
  fields.container = m[3]!.trim();
  fields.volume = m[4]!;
  fields.year = m[5]!;
  fields.pages = normalizePages(m[6]);
  fields.doi = extractDoi(text);
  fields.url = extractUrl(text);
  if (fields.authors.length === 0) return null;
  return { fields, confidence: 0.6, method: "elsevier-num" };
}

/* -------------------------------------------------------------------- APA -- */

function tryApa(text: string): ParsedReference | null {
  // Family, F. M., Family2, G. (2020). Title. Container, 12(3), 45–67. doi:...
  const m = text.match(
    /^(.{2,250}?)\s*\((\d{4})[a-z]?\)\.\s+([\p{Lu}][^.]{3,300}?)(?:\.\s*(?:In\s+)?([^.]{2,200}?),\s*)?(?:([\dIVXivx]+)\s*\(([\dIVXivx]+)\),\s*)?((?:[\d\u2013-]+\s*[.,]?)?)\s*(?:https?:\/\/\S+|doi:\S+)?\.?\s*$/u,
  );
  if (!m) return null;
  const fields = emptyBibFields();
  fields.type = m[4] ? "chapter" : "article-journal";
  fields.authors = parseApaAuthors(m[1]!);
  fields.year = m[2]!;
  fields.title = m[3]!.trim();
  fields.container = m[4]?.replace(/^In\s+/i, "").trim() || null;
  fields.volume = m[5] ?? null;
  fields.issue = m[6] ?? null;
  fields.pages = m[7] ? normalizePages(m[7]) : null;
  fields.doi = extractDoi(text);
  fields.url = extractUrl(text);
  fields.publisher = null;
  if (fields.authors.length === 0) return null;
  return { fields, confidence: 0.6, method: "apa" };
}

function parseApaAuthors(part: string): RefAuthor[] {
  const cleaned = part
    .replace(/\s*&\s*/g, ", and ")
    .replace(/,\s*and\s+/g, "; ")
    .replace(/\s+and\s+/g, "; ")
    .replace(/;\s*$/, "")
    .replace(/,\s*$/, "")
    .replace(/\.\s*$/, "")
    .replace(/,\s*et\s+al\.?$/i, "")
    .trim();
  const names = cleaned.split(/;\s*/).map((s) => s.trim()).filter(Boolean);
  const out: RefAuthor[] = [];
  for (const n of names) {
    // "Family, F. M." / "van Family, F." / plain "Family F. M."
    const vm = n.match(
      /^((?:[\p{Lu}][\p{L}'’-]*\s+)?(?:van|von|de|della|der|bin|ibn|al)\s+)?([\p{Lu}][\p{L}'’-]+),\s*(.+)$/u,
    );
    if (vm) {
      const particle = vm[1]?.trim() ?? null;
      const given = vm[3]!.replace(/\.$/, "").trim();
      out.push({
        literal: n,
        family: vm[2]!,
        given: given || null,
        particle,
        suffix: null,
        sequence: out.length === 0 ? "first" : "additional",
        organization: false,
      });
      continue;
    }
    const sm = n.match(/^(.+?)\s+((?:[\p{Lu}]\.\s*)+)$/u);
    if (sm) {
      out.push({
        literal: n,
        family: sm[1]!,
        given: sm[2]!.trim().replace(/\.\s*/g, " ").trim(),
        particle: null,
        suffix: null,
        sequence: out.length === 0 ? "first" : "additional",
        organization: false,
      });
      continue;
    }
    // plain surname or an organisation
    out.push({
      literal: n,
      family: n,
      given: null,
      particle: null,
      suffix: null,
      sequence: out.length === 0 ? "first" : "additional",
      organization: !/\s/.test(n),
    });
  }
  return out;
}

/* ----------------------------------------------------------------- shared -- */

export function extractDoi(text: string): string | null {
  const m =
    text.match(/https?:\/\/(?:dx\.)?doi\.org\/(\S+?)[).\s]*$/i) ??
    text.match(/\bdoi:\s*(\S+?)[).\s]*$/i) ??
    text.match(/\b(?:doi|DOI|Doi)[\s:.]*((?:10\.\d{4,9}\/\S+?))[).\s]*$/i);
  return m ? normalizeDoi(m[1]) : null;
}

function extractUrl(text: string): string | null {
  const m = text.match(/https?:\/\/(?!dx\.doi\.org)([^\s)]+)/);
  return m ? m[0].replace(/[).\s]+$/, "") : null;
}
