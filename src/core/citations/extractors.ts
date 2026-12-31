/**
 * Citation-plugin extractors (R8.4 table, R8.4.2–R8.4.4).
 *
 * Families and where they live (per the brief):
 *   Mendeley Cite    w:sdt tagged MENDELEY_CITATION_v3_<base64 JSON>
 *   Mendeley legacy  field ADDIN CSL_CITATION {json} / ADDIN Mendeley Citation
 *   Zotero           field ADDIN ZOTERO_ITEM CSL_CITATION {json}
 *   EndNote          field ADDIN EN.CITE (+ EN.CITE.DATA / w:fldData payload)
 *   Word sources     field CITATION Tag \l 1033 + customXml/item*.xml sources
 *   Typed text       [n] and (Author, 2020) patterns (fallback, R8.4.12)
 *
 * Mixed plugins are allowed; each occurrence carries its family (R8.4.4).
 */

import type { XElement} from "../ooxml/xml-parser.js";
import { parseXml } from "../ooxml/xml-parser.js";
import type { OoxmlPackage } from "../ooxml/package.js";
import { NS } from "../ooxml/package.js";
import type { FieldInstance } from "../fields/field-parser.js";
import { decodeBase64Lenient, decodeTextPayload, safeJsonParse } from "../fields/payload.js";
import type { BibFields, CitationFamily} from "../model/ir.js";
import { emptyBibFields } from "../model/ir.js";
import { cslItemToFields } from "./csl.js";

export interface ExtractedItem {
  /** Plugin-local provisional id (identity resolution happens later, R8.4.5). */
  pluginKey: string;
  fields: BibFields;
  confidence: number;
  family: CitationFamily;
  editedCitation: boolean;
}

export interface ExtractedOccurrence {
  family: CitationFamily;
  renderedText: string;
  paraIndex: number;
  offset: number;
  items: ExtractedItem[];
  prefix: string | null;
  locator: string | null;
  label: string | null;
  suffix: string | null;
  authorOnly: boolean;
  suppressAuthor: boolean;
  edited: boolean;
  /** Non-fatal problem notes ("unknown Mendeley tag version", malformed JSON…). */
  diagnostics: string[];
  /** Typed citations carry a bracket number for reference-list linking. */
  typedNumber: string | null;
}

export interface ExtractedBibliography {
  family: CitationFamily;
  paraIndex: number;
  /** Rendered entries inside the bibliography field/sdt (evidence). */
  entryCount: number;
}

export interface ExtractionResult {
  occurrences: ExtractedOccurrence[];
  bibliographies: ExtractedBibliography[];
  diagnostics: string[];
  families: CitationFamily[];
}

const DIAG = {
  badJson: "CITATION-BAD-JSON",
  unknownTag: "CITATION-UNKNOWN-TAG",
  payloadMissing: "CITATION-PAYLOAD-MISSING",
} as const;

/* ------------------------------------------------------------- helpers -- */

/** Brace-balanced JSON scan (R8.4 table: legacy Mendeley / Zotero parse rule). */
export function braceBalancedJson(text: string): string | null {
  const start = text.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i]!;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (c === "\\") {
      escaped = inString;
      continue;
    }
    if (c === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (c === "{") depth++;
    else if (c === "}") {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

function strOrNull(v: unknown): string | null {
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

/* eslint-disable @typescript-eslint/no-explicit-any */

/* --------------------------------------------------------- CSL payloads -- */

interface CslParts {
  itemDatas: any[];
  prefix: string | null;
  locator: string | null;
  label: string | null;
  suffix: string | null;
  suppressAuthor: boolean;
  authorOnly: boolean;
  formatted: string | null;
  previouslyFormatted: string | null;
  isEdited: boolean;
}

function parseCslCitationJson(json: any): CslParts {
  const parts: CslParts = {
    itemDatas: [],
    prefix: null,
    locator: null,
    label: null,
    suffix: null,
    suppressAuthor: false,
    authorOnly: false,
    formatted: null,
    previouslyFormatted: null,
    isEdited: false,
  };
  const items = Array.isArray(json?.citationItems) ? json.citationItems : [];
  for (const ci of items) {
    if (ci?.itemData) parts.itemDatas.push(ci.itemData);
    parts.prefix ??= strOrNull(ci?.prefix);
    parts.suffix ??= strOrNull(ci?.suffix);
    parts.locator ??= strOrNull(ci?.locator);
    parts.label ??= strOrNull(ci?.label);
    if (ci?.["suppress-author"] === true) parts.suppressAuthor = true;
    if (ci?.["author-only"] === true) parts.authorOnly = true;
  }
  const mendeley = json?.mendeley ?? {};
  parts.formatted = strOrNull(mendeley?.formattedCitation) ?? strOrNull(json?.properties?.formattedCitation);
  parts.previouslyFormatted = strOrNull(mendeley?.previouslyFormattedCitation);
  parts.isEdited =
    json?.isEdited === true ||
    json?.manualOverride?.isManuallyOverridden === true ||
    mendeley?.isEdited === true ||
    mendeley?.manualOverride?.isManuallyOverridden === true;
  return parts;
}

function itemsFromCsl(
  itemDatas: any[],
  family: CitationFamily,
  edited: boolean,
  fallbackKey: string,
): ExtractedItem[] {
  if (itemDatas.length === 0) return [];
  return itemDatas.map((itemData, i) => ({
    pluginKey: `${fallbackKey}:${i}`,
    fields: cslItemToFields(itemData),
    confidence: 0.95,
    family,
    editedCitation: edited,
  }));
}

/* ------------------------------------------------------------ main entry -- */

export interface ExtractContext {
  /** All document.xml paragraphs in pre-order (same order the caller uses). */
  paragraphs: XElement[];
  /** Parsed fields (from parseFields over the same paragraph list). */
  fields: FieldInstance[];
  /** customXml bibliography sources for Word-source citations. */
  wordSources: Map<string, BibFields>;
  /** docProps/custom.xml Zotero preference detection (diagnostic only). */
  zoteroPrefs: boolean;
}

export function extractCitations(ctx: ExtractContext): ExtractionResult {
  const occurrences: ExtractedOccurrence[] = [];
  const bibliographies: ExtractedBibliography[] = [];
  const diagnostics: string[] = [];
  const families = new Set<CitationFamily>();

  // 1. SDT-based Mendeley Cite (R8.4 table row 1).
  for (let pi = 0; pi < ctx.paragraphs.length; pi++) {
    const p = ctx.paragraphs[pi]!;
    for (const sdt of p.findAll("w:sdt")) {
      const tag = sdt.child("w:sdtPr")?.child("w:tag")?.attrNs(NS.w, "val");
      if (!tag) continue;
      if (tag.startsWith("MENDELEY_CITATION_v3_")) {
        const occ = mendeleyCiteOccurrence(sdt, tag, pi);
        if (occ) {
          occurrences.push(occ);
          families.add("mendeley-cite");
        }
      } else if (tag.startsWith("MENDELEY_BIBLIOGRAPHY")) {
        const content = sdt.child("w:sdtContent");
        const entries = content ? content.findAll("w:p").length : 0;
        bibliographies.push({ family: "mendeley-cite", paraIndex: pi, entryCount: entries });
      }
    }
  }

  // 2. Field-based plugins.
  for (const field of ctx.fields) {
    const instr = field.instruction;
    const occ = fieldOccurrence(field, ctx.wordSources, diagnostics);
    if (occ.family === "mendeley-legacy" || occ.family === "zotero" || occ.family === "endnote" || occ.family === "word-source") {
      occurrences.push(occ);
      families.add(occ.family);
    } else if (instr.includes("CSL_BIBLIOGRAPHY") || /MENDELEY BIBLIOGRAPHY/i.test(instr) || /ZOTERO_BIB/.test(instr) || /EN\.REFLIST/.test(instr) || instr.trim().startsWith("BIBLIOGRAPHY")) {
      const family: CitationFamily = /ZOTERO_BIB/.test(instr)
        ? "zotero"
        : /EN\.REFLIST/.test(instr)
          ? "endnote"
          : /MENDELEY BIBLIOGRAPHY/i.test(instr)
            ? "mendeley-legacy"
            : "word-source";
      bibliographies.push({
        family,
        paraIndex: field.startParaIndex,
        entryCount: field.resultText.split(/\n|¶/).filter((s) => s.trim()).length || field.resultRuns.length,
      });
      families.add(family);
    }
  }

  return { occurrences, bibliographies, diagnostics, families: [...families] };
}

/** Citation-run helper for the parser (Phase 1 item 2): a w:sdt whose tag is a
 *  Mendeley Cite citation becomes a real citation occurrence so it can be
 *  inserted inline as a citation run. Null when the sdt is not a citation. */
export function mendeleySdtOccurrence(sdt: XElement, paraIndex: number): ExtractedOccurrence | null {
  const tag = sdt.child("w:sdtPr")?.child("w:tag")?.attrNs(NS.w, "val");
  if (!tag || !tag.startsWith("MENDELEY_CITATION_v3_")) return null;
  return mendeleyCiteOccurrence(sdt, tag, paraIndex);
}

function mendeleyCiteOccurrence(
  sdt: XElement,
  tag: string,
  paraIndex: number,
): ExtractedOccurrence | null {
  const b64 = tag.slice("MENDELEY_CITATION_v3_".length);
  const rendered = sdt.child("w:sdtContent")?.textContent ?? "";
  const diagnosticsLocal: string[] = [];
  let parts: CslParts | null = null;
  if (b64) {
    const bytes = decodeBase64Lenient(b64);
    const text = bytes ? decodeTextPayload(bytes) : null;
    if (text) {
      const parsed = safeJsonParse(text);
      if (parsed.ok) {
        parts = parseCslCitationJson(parsed.value);
      } else {
        diagnosticsLocal.push(`${DIAG.badJson}: Mendeley Cite payload failed guarded JSON parse`);
      }
    } else {
      diagnosticsLocal.push(`${DIAG.payloadMissing}: Mendeley Cite payload did not decode`);
    }
  } else {
    diagnosticsLocal.push(`${DIAG.payloadMissing}: Mendeley Cite tag carries no payload`);
  }
  if (!parts) parts = emptyParts(rendered);
  return {
    family: "mendeley-cite",
    renderedText: rendered,
    paraIndex,
    offset: -1,
    items: itemsFromCsl(parts.itemDatas, "mendeley-cite", parts.isEdited, `mendeley-cite-${Math.abs(hashString(tag))}`),
    prefix: parts.prefix,
    locator: parts.locator,
    label: parts.label,
    suffix: parts.suffix,
    authorOnly: parts.authorOnly,
    suppressAuthor: parts.suppressAuthor,
    edited: parts.isEdited,
    diagnostics: diagnosticsLocal,
    typedNumber: null,
  };
}

function emptyParts(rendered: string): CslParts {
  return {
    itemDatas: [],
    prefix: null,
    locator: null,
    label: null,
    suffix: null,
    suppressAuthor: false,
    authorOnly: false,
    formatted: rendered || null,
    previouslyFormatted: null,
    isEdited: false,
  };
}

export function fieldOccurrence(
  field: FieldInstance,
  wordSources: Map<string, BibFields>,
  diagnostics: string[],
): ExtractedOccurrence {
  const instr = field.instruction.trim();
  const rendered = field.resultText;

  // Zotero: ADDIN ZOTERO_ITEM CSL_CITATION {json} (no space between tokens).
  if (instr.includes("ZOTERO_ITEM")) {
    const jsonText = braceBalancedJson(instr);
    let parts = emptyParts(rendered);
    const diags: string[] = [];
    if (jsonText) {
      const parsed = safeJsonParse(jsonText);
      if (parsed.ok) parts = parseCslCitationJson(parsed.value);
      else diags.push(`${DIAG.badJson}: Zotero payload failed guarded JSON parse`);
    } else {
      diags.push(`${DIAG.badJson}: no brace-balanced JSON in Zotero field`);
    }
    // R8.4.3 edited-citation rule for legacy plugins: rendered ≠ previouslyFormatted.
    const edited = !!parts.previouslyFormatted && rendered.trim() !== parts.previouslyFormatted.trim();
    return makeOccurrence("zotero", rendered, field, itemsFromCsl(parts.itemDatas, "zotero", edited, `zotero-${Math.abs(hashString(instr))}`), parts, edited, diags);
  }

  // Mendeley legacy: ADDIN CSL_CITATION {json} or ADDIN Mendeley Citation{UUID} CSL_CITATION.
  if (instr.includes("CSL_CITATION") || /ADDIN\s+Mendeley Citation/i.test(instr)) {
    const jsonText = braceBalancedJson(instr);
    let parts = emptyParts(rendered);
    const diags: string[] = [];
    if (jsonText) {
      const parsed = safeJsonParse(jsonText);
      if (parsed.ok) parts = parseCslCitationJson(parsed.value);
      else diags.push(`${DIAG.badJson}: Mendeley payload failed guarded JSON parse`);
    } else {
      diags.push(`${DIAG.badJson}: no brace-balanced JSON in Mendeley field`);
    }
    const edited = !!parts.previouslyFormatted && rendered.trim() !== parts.previouslyFormatted.trim();
    return makeOccurrence("mendeley-legacy", rendered, field, itemsFromCsl(parts.itemDatas, "mendeley-legacy", edited, `mendeley-${Math.abs(hashString(instr))}`), parts, edited, diags);
  }

  // EndNote: ADDIN EN.CITE with nested EN.CITE.DATA or base64 in w:fldData.
  if (instr.includes("EN.CITE")) {
    return endnoteOccurrence(field, rendered, diagnostics);
  }

  // Word sources: CITATION Tag \l 1033 (sources live in customXml/item*.xml).
  if (/\bCITATION\b/.test(instr) && !instr.includes("CSL_CITATION")) {
    const tags = parseWordCitationInstruction(instr);
    const items: ExtractedItem[] = [];
    const diags: string[] = [];
    for (const tag of tags) {
      const src = wordSources.get(tag);
      if (src) {
        items.push({
          pluginKey: `word-source:${tag}`,
          fields: src,
          confidence: 0.9,
          family: "word-source",
          editedCitation: false,
        });
      } else {
        diags.push(`${DIAG.payloadMissing}: Word source "${tag}" not found in customXml`);
      }
    }
    const parts = emptyParts(rendered);
    return makeOccurrence("word-source", rendered, field, items, parts, false, diags);
  }

  // Not a citation plugin.
  return makeOccurrence("typed", rendered, field, [], emptyParts(rendered), false, []);
}

function endnoteOccurrence(field: FieldInstance, rendered: string, _diagnostics: string[]): ExtractedOccurrence {
  const diags: string[] = [];
  let payloadXml: string | null = null;
  const m = field.instruction.match(/EN\.CITE\.DATA\s*<([\s\S]*?)>\s*$/);
  if (m) {
    payloadXml = field.instruction.slice(field.instruction.indexOf("<"));
  } else if (field.fldData.length > 0) {
    const bytes = decodeBase64Lenient(field.fldData[0]!);
    payloadXml = bytes ? decodeTextPayload(bytes) : null;
    if (!payloadXml) diags.push(`${DIAG.payloadMissing}: EndNote fldData did not decode`);
  }
  let items: ExtractedItem[] = [];
  if (payloadXml) {
    try {
      const root = parseXml(payloadXml);
      const cites = root.qname === "Cite" ? [root] : root.findAll("Cite");
      if (cites.length === 0 && root.local === "Citation") {
        cites.push(...root.findAll("Cite"));
      }
      items = cites.map((c, i) => ({
        pluginKey: `endnote:${Math.abs(hashString(field.instruction))}:${i}`,
        fields: endnoteCiteToFields(c),
        confidence: 0.55, // R8.4.11: EndNote is best effort, marked low confidence
        family: "endnote",
        editedCitation: false,
      }));
    } catch (e) {
      diags.push(`${DIAG.badJson}: EndNote payload XML failed to parse: ${e instanceof Error ? e.message : "unknown"}`);
    }
  } else if (!m) {
    diags.push(`${DIAG.payloadMissing}: EndNote field has no EN.CITE.DATA payload`);
  }
  const parts = emptyParts(rendered);
  return makeOccurrence("endnote", rendered, field, items, parts, false, diags);
}

/** EndNote cite XML is flat tags; map them case-insensitively (best effort). */
function endnoteCiteToFields(cite: XElement): BibFields {
  const f = emptyBibFields();
  f.type = "article-journal";
  const authors: { literal: string; family: string | null; given: string | null; particle: string | null; suffix: string | null; sequence: "first" | "additional"; organization: boolean }[] = [];
  for (const el of cite.descendants()) {
    const tag = el.local.toLowerCase();
    if (tag === "author") {
      const style = (el.attr("Style") ?? "").toLowerCase();
      if (style.includes("author")) {
        authors.push({
          literal: el.textContent,
          family: el.textContent,
          given: null,
          particle: null,
          suffix: null,
          sequence: authors.length === 0 ? "first" : "additional",
          organization: false,
        });
      }
    } else if (tag === "title") {
      f.title ??= el.textContent;
    } else if (tag === "year") {
      f.year ??= el.textContent.trim() || null;
    } else if (tag === "journal") {
      f.container ??= el.textContent;
    } else if (tag === "volume") {
      f.volume ??= el.textContent.trim() || null;
    } else if (tag === "issue") {
      f.issue ??= el.textContent.trim() || null;
    } else if (tag === "pages") {
      f.pages ??= el.textContent.trim().replace(/\s*[-–]\s*/g, "--") || null;
    } else if (tag === "url") {
      f.url ??= el.textContent.trim() || null;
    } else if (tag === "publisher") {
      f.publisher ??= el.textContent;
    } else if (tag === "city") {
      f.address ??= el.textContent;
    }
  }
  f.authors = authors;
  return f;
}

/** Word CITATION instruction: a sequence of tags with \flag modifiers. */
function parseWordCitationInstruction(instr: string): string[] {
  // e.g. " CITATION Smith2020 \l 1033 " or " CITATION TagA \l 1033  \p p. 5 TagB \l 1033"
  const body = instr.replace(/^[\s\\]*CITATION\s*/i, "");
  const tokens = body.split(/(?=\\[a-z])|\s{2,}/).map((t) => t.trim());
  const tags: string[] = [];
  for (const t of tokens) {
    if (!t || t.startsWith("\\")) continue;
    const flagMatch = t.match(/^\\[a-z]\s*\S*$/);
    if (flagMatch) continue;
    const cleaned = t
      .replace(/\\[a-z]\s*[\d]*/g, " ")
      .replace(/\\[a-z]/g, " ")
      .trim();
    if (cleaned && !/^[\d]+$/.test(cleaned)) tags.push(cleaned);
  }
  return tags;
}

function makeOccurrence(
  family: CitationFamily,
  renderedText: string,
  field: FieldInstance,
  items: ExtractedItem[],
  parts: CslParts,
  edited: boolean,
  diagnostics: string[],
): ExtractedOccurrence {
  return {
    family,
    renderedText,
    paraIndex: field.startParaIndex,
    offset: field.startOffset,
    items,
    prefix: parts.prefix,
    locator: parts.locator,
    label: parts.label,
    suffix: parts.suffix,
    authorOnly: parts.authorOnly,
    suppressAuthor: parts.suppressAuthor,
    edited,
    diagnostics,
    typedNumber: null,
  };
}

/** Read word-source bibliography from customXml/item*.xml (R8.4 Word sources row). */
export function readWordSources(pkg: OoxmlPackage): Map<string, BibFields> {
  const out = new Map<string, BibFields>();
  for (const part of pkg.listParts()) {
    if (!/^customXml\/item\d*\.xml$/i.test(part)) continue;
    try {
      const root = pkg.readXml(part);
      for (const src of root.findAllByLocal("Source")) {
        const tag = src.childByLocal("Tag")?.textContent ?? null;
        const fields = wordSourceToFields(src);
        if (tag) out.set(tag, fields);
      }
    } catch {
      // customXml problems are diagnostics, never fatal.
    }
  }
  return out;
}

function wordSourceToFields(src: XElement): BibFields {
  const f = emptyBibFields();
  const typeEl = src.childByLocal("SourceType");
  f.type = typeEl?.textContent ?? null;
  f.title = src.childByLocal("Title")?.textContent ?? null;
  f.year = src.childByLocal("Year")?.textContent?.trim() ?? null;
  f.container =
    src.childByLocal("JournalName")?.textContent ??
    src.childByLocal("BookTitle")?.textContent ??
    null;
  f.volume = src.childByLocal("Volume")?.textContent?.trim() ?? null;
  f.issue = src.childByLocal("IssueNumber")?.textContent?.trim() ?? null;
  f.pages = src.childByLocal("Pages")?.textContent?.trim().replace(/\s*[-–]\s*/g, "--") ?? null;
  f.publisher = src.childByLocal("Publisher")?.textContent ?? null;
  f.address = src.childByLocal("City")?.textContent ?? null;
  f.edition = src.childByLocal("Edition")?.textContent ?? null;
  f.url = src.childByLocal("URL")?.textContent?.trim() ?? null;
  f.doi = src.childByLocal("DOI")?.textContent?.trim() ?? null;
  // Authors: b:Author/b:Author/b:NameList/b:Person/{b:Last,b:First,b:Middle}
  const persons = src.findAllByLocal("Person");
  const authors = [];
  for (const person of persons) {
    const last = person.childByLocal("Last")?.textContent ?? null;
    const firstEl = person.childByLocal("First")?.textContent ?? null;
    const middle = person.childByLocal("Middle")?.textContent ?? null;
    const given = [firstEl, middle].filter(Boolean).join(" ") || null;
    if (!last && !given) continue;
    authors.push({
      literal: [given, last].filter(Boolean).join(" "),
      family: last,
      given,
      particle: null,
      suffix: null,
      sequence: authors.length === 0 ? ("first" as const) : ("additional" as const),
      organization: false,
    });
  }
  f.authors = authors;
  return f;
}

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return h;
}
