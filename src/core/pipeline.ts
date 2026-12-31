/**
 * Pipeline stage 2: manuscript assembly (R8.3 + R8.4 + R8.4.12).
 * Pure functions over the parsed IR — no DOM, no I/O (R8.3.11).
 */

import type { OoxmlPackage } from "./ooxml/package.js";
import type {
  CitationOccurrence,
  ExtraSection,
  FigureInfo,
  FootnoteDef,
  HeadingBlock,
  Ledger,
  Manuscript,
  ParagraphBlock,
  RefItem,
  Run,
} from "./model/ir.js";
import type {
  BodyItem
} from "./model/ir.js";
import type { parseDocument} from "./parser.js";
import { detectCaption } from "./parser.js";
import { extractFrontMatter, applyCorrespondenceEvidence } from "./structure/frontmatter.js";
import { classifyDeclarationHeading } from "./structure/headings.js";
import { bibIdentity, mergeByIdentity } from "./citations/identity.js";
import { assignCiteKeys } from "./citations/citekeys.js";
import { cslTypeToEntryType } from "./citations/csl.js";
import { parseReferenceLine } from "./citations/reference-parser.js";
import type { TypedCitation} from "./citations/typed.js";
import { scanTypedCitations } from "./citations/typed.js";
import { textOfRuns } from "./util/doc.js";

export interface AssembleOptions {
  /** Merged cite keys from omnitex.lock.json (P6). */
  lockedKeys?: Record<string, string>;
}

export function assembleManuscript(
  pkg: OoxmlPackage,
  ledger: Ledger,
  parsed: ReturnType<typeof parseDocument>,
  opts: AssembleOptions = {},
): { manuscript: Manuscript; nearDuplicates: Array<{ a: string; b: string; reason: string }> } {
  // Bold "Abstract"/"Keywords" label paragraphs are detected as headings by
  // R8.3.1 — they belong to the front matter, so demote them back to paras.
  const FM_LABEL_RE = /^(abstract|summary|keywords?|key words|index terms|摘要|关键词|关键字|الملخص|كلمات مفتاحية)\s*[:：]?$/i;
  const body: BodyItem[] = parsed.body.map((b): BodyItem => {
    if (b.kind === "heading" && b.text.length < 80 && FM_LABEL_RE.test(b.text.trim())) {
      return {
        kind: "para",
        paraIndex: b.paraIndex,
        runs: [{ kind: "text", text: b.text.trim(), bold: true, italic: false, mono: false }],
        styleId: b.text.trim().toLowerCase(),
        outlineLevel: null,
        numId: null,
        ilvl: null,
    listOrdered: null,
        alignment: null,
        bidi: false,
        lang: null,
        typedNumber: null,
        caption: null,
        bookmarkName: null,
        maxFontHalfPoints: null,
      };
    }
    return b;
  });
  const paras = body.filter((b): b is ParagraphBlock => b.kind === "para");
  const headings = body.filter((b): b is HeadingBlock => b.kind === "heading");

  // ---- front matter (R8.3.2)
  const textOf = (p: ParagraphBlock) => textOfRuns(p.runs);
  const firstHeading = body.find((b): b is HeadingBlock => b.kind === "heading");
  const fm = extractFrontMatter(paras, textOf, {
    firstHeadingParaIndex: firstHeading ? firstHeading.paraIndex : null,
  });
  applyCorrespondenceEvidence(
    fm.frontMatter,
    paras.map((p) => ({ text: textOf(p), paraIndex: p.paraIndex })),
  );
  for (const note of fm.notes) {
    ledger.add({
      kind: "note",
      area: "front-matter",
      reasonCode: "FM-NOTE",
      message: note,
      location: { nearestHeading: null, paraIndex: null },
      confidence: null,
      origin: "rule",
    });
  }

  // ---- declarations (R8.3.3): heading text classified → collect following paras
  const extraSections: ExtraSection[] = [];
  const headingIndices = new Map<HeadingBlock, number>();
  body.forEach((b, i) => {
    if (b.kind === "heading") headingIndices.set(b, i);
  });
  const consumedBodies = new Set<number>();
  for (const [h, idx] of headingIndices) {
    const kind = classifyDeclarationHeading(h.text);
    if (!kind) continue;
    const paragraphs: string[] = [];
    for (let i = idx + 1; i < body.length; i++) {
      const b = body[i]!;
      if (b.kind === "heading") break;
      const t = b.kind === "para" ? textOf(b).trim() : "";
      if (t !== "") paragraphs.push(t);
      consumedBodies.add(i);
    }
    if (paragraphs.length > 0) {
      extraSections.push({ heading: h.text, kind, paragraphs });
    }
  }

  // ---- reference list detection (R8.4.12)
  const REFERENCES_HEADING_RE =
    /^(references?|bibliography|works cited|reference list|参考文献|文\s*献|參考文獻|المراجع|قائمة المراجع|المصادر)$/i;
  const referenceEntries: Array<{ text: string; item: RefItem }> = [];
  for (const [h, idx] of headingIndices) {
    if (!REFERENCES_HEADING_RE.test(h.text.trim())) continue;
    for (let i = idx + 1; i < body.length; i++) {
      const b = body[i]!;
      if (b.kind === "heading") break;
      if (b.kind !== "para") continue;
      const t = textOf(b).trim();
      if (t.length < 8) continue;
      const parsedRef = parseReferenceLine(t);
      referenceEntries.push({ text: t, item: null as unknown as RefItem });
      const last = referenceEntries[referenceEntries.length - 1]!;
      last.item = {
        id: "",
        key: "",
        family: "typed",
        entryType: mapEntryType(parsedRef.fields.type),
        fields: parsedRef.fields,
        confidence: parsedRef.confidence,
        origin: "rule",
        editedCitation: false,
        mergeNotes: [],
        uncited: false,
      };
    }
    break;
  }

  // ---- typed citation occurrences in plain paragraphs (R8.4.12).
  // The reference list itself is excluded: a line "[1] A. B. Smith…" must not
  // become a citation of its own entry (the entry then counted as cited, no
  // \nocite was emitted and bibtex silently dropped the reference).
  const refListParaIndices = new Set<number>();
  for (const [h, idx] of headingIndices) {
    if (!REFERENCES_HEADING_RE.test(h.text.trim())) continue;
    for (let i = idx + 1; i < body.length; i++) {
      const b = body[i]!;
      if (b.kind === "heading") break;
      if (b.kind === "para") refListParaIndices.add(b.paraIndex);
    }
    break;
  }
  const typedOccurrences: Array<{ occ: CitationOccurrence; typed: TypedCitation }> = [];
  for (const p of paras) {
    if (refListParaIndices.has(p.paraIndex)) continue;
    const t = textOf(p);
    for (const typed of scanTypedCitations(t)) {
      typedOccurrences.push({
        occ: {
          family: "typed",
          renderedText: typed.renderedText,
          itemIds: [],
          prefix: null,
          locator: null,
          label: null,
          suffix: null,
          authorOnly: false,
          suppressAuthor: false,
          edited: false,
          paraIndex: p.paraIndex,
          offset: typed.offset,
        },
        typed,
      });
    }
  }

  // ---- build the citation item list: plugin items + parsed reference entries
  const pluginItems: RefItem[] = [];
  for (const occ of parsed.occurrences) {
    for (const item of occ.items) {
      pluginItems.push({
        id: "",
        key: "",
        family: item.family,
        entryType: mapEntryType(item.fields.type),
        fields: item.fields,
        confidence: item.confidence,
        origin: "rule",
        editedCitation: item.editedCitation,
        mergeNotes: [],
        uncited: false,
      });
    }
  }
  const allItems: RefItem[] = [...pluginItems, ...referenceEntries.map((e) => e.item)];
  const merged = mergeByIdentity(allItems);
  const itemsById = new Map<string, RefItem>();
  for (const item of merged.items.values()) itemsById.set(item.id, item);

  // cite keys (R8.4.6, P6)
  const keys = assignCiteKeys([...itemsById.values()], { locked: opts.lockedKeys ?? {} });
  for (const [id, key] of keys) {
    const item = itemsById.get(id);
    if (item) item.key = key;
  }
  for (const item of itemsById.values()) {
    ledger.add({
      kind: "rendered",
      area: "citation",
      reasonCode: "CITATION-ITEM",
      message: `${item.entryType} ${item.key} (${item.family}) — confidence ${item.confidence.toFixed(2)}${item.editedCitation ? ", edited citation" : ""}`,
      location: { nearestHeading: null, paraIndex: null },
      confidence: item.confidence,
      origin: item.origin,
    });
  }

  // ---- occurrences → item ids (identity ids computed the same way the merger does)
  const occurrences: CitationOccurrence[] = [];
  for (const occ of parsed.occurrences) {
    occurrences.push({
      ...occ,
      itemIds: occ.items.map((item) => bibIdentity(item.fields)),
    });
  }
  for (const { occ, typed } of typedOccurrences) {
    // link by bracket number → reference entry order
    const linkedIds = linkTypedToEntries(
      typed,
      referenceEntries.map((e) => ({ id: bibIdentity(e.item.fields), fields: e.item.fields })),
    );
    occurrences.push({ ...occ, itemIds: linkedIds });
  }

  // ---- resolved typed citations become real citation runs in the body
  // (Phase 1 item 2): the literal "[1]"/"(Smith, 2020)" text is replaced by a
  // citation run the renderer turns into \citep. Unresolved ones keep the
  // rendered text (numbers still match the kept list).
  for (let oi = 0; oi < occurrences.length; oi++) {
    const occ = occurrences[oi]!;
    if (occ.family !== "typed" || occ.itemIds.length === 0) continue;
    const p = body.find(
      (b): b is ParagraphBlock => b.kind === "para" && b.paraIndex === occ.paraIndex,
    );
    if (!p) continue;
    if (spliceCitationRun(p, occ, oi)) {
      ledger.add({
        kind: "rendered",
        area: "citation",
        reasonCode: "TYPED-CITATION-CONVERTED",
        message: `Typed citation "${occ.renderedText}" converted to \\cite (${occ.itemIds.length} item${occ.itemIds.length === 1 ? "" : "s"}).`,
        location: { nearestHeading: null, paraIndex: occ.paraIndex },
        confidence: null,
        origin: "rule",
      });
    }
  }

  // ---- remove front-matter paragraphs from the body flow: they are rendered
  // by the front-matter macros; every removal gets a ledger row (P2).
  // ---- figures: deterministic output names (R8.6)
  const figures = parsed.figures.map((f, i) => ({ ...f, outputName: `fig-${String(i + 1).padStart(3, "0")}` }));

  const fmConsumed = new Set(fm.consumedParaIndices);
  const captionText = (p: ParagraphBlock): string =>
    p.runs
      .map((r) => (r.kind === "text" ? r.text : r.kind === "link" ? r.text : ""))
      .join("")
      .trim();
  // figure captions: a caption paragraph right after a paragraph with an image run
  for (let i = 0; i < body.length; i++) {
    const b = body[i]!;
    if (b.kind !== "para") continue;
    if (!b.runs.some((r) => r.kind === "image")) continue;
    const next = body[i + 1];
    if (next && next.kind === "para" && next.caption?.kind === "fig") {
      fmConsumed.add(next.paraIndex);
      const imgRun = b.runs.find((r): r is Extract<typeof r, { kind: "image" }> => r.kind === "image");
      const fig = figures.find((f) => f.figureId === imgRun?.figureId);
      if (fig) fig.captionText = captionText(next);
    }
  }
  // table captions: a caption paragraph right before a table
  for (let i = 0; i < body.length; i++) {
    const b = body[i]!;
    if (b.kind !== "table") continue;
    for (let j = i - 1; j >= 0 && i - j <= 2; j--) {
      const prev = body[j]!;
      if (prev.kind === "heading") break;
      if (prev.kind === "para" && prev.caption?.kind === "tab") {
        fmConsumed.add(prev.paraIndex);
        b.captionText = captionText(prev);
        break;
      }
    }
  }
  const hasResolvableCitations = occurrences.some((o) => o.itemIds.length > 0);
  const body2 = body.filter((b) => {
    if (b.kind !== "para") return true;
    if (fmConsumed.has(b.paraIndex)) {
      ledger.add({
        kind: "rendered",
        area: "front-matter",
        reasonCode: "FM-CONSUMED",
        message: "Front-matter/caption paragraph rendered through its structured slot instead of the body flow.",
        location: { nearestHeading: null, paraIndex: b.paraIndex },
        confidence: null,
        origin: "rule",
      });
      return false;
    }
    return true;
  });
  // when citations resolve, the whole typed reference list (heading + entries)
  // is regenerated by \bibliography{refs}; entries stay visible in the report
  const refsEntryParaIndices = new Set<number>();
  if (hasResolvableCitations) {
    for (let i = 0; i < body.length; i++) {
      const b = body[i]!;
      if (b.kind === "heading" && REFERENCES_HEADING_RE.test(b.text.trim())) {
        for (let j = i + 1; j < body.length; j++) {
          const nb = body[j]!;
          if (nb.kind === "heading") break;
          if (nb.kind === "para") refsEntryParaIndices.add(nb.paraIndex);
        }
        break;
      }
    }
  }
  const body3 = body2.filter((b) => {
    if (b.kind === "heading" && hasResolvableCitations && REFERENCES_HEADING_RE.test(b.text.trim())) {
      ledger.add({
        kind: "rendered",
        area: "citation",
        reasonCode: "REFERENCES-REGENERATED",
        message: "Reference list regenerated from refs.bib via \bibliography; the original typed list is preserved in the conversion report.",
        location: { nearestHeading: null, paraIndex: b.paraIndex },
        confidence: null,
        origin: "rule",
      });
      return false;
    }
    if (b.kind === "para" && refsEntryParaIndices.has(b.paraIndex)) {
      const t = textOf(b);
      ledger.add({
        kind: "rendered",
        area: "citation",
        reasonCode: "REFERENCE-ENTRY-TO-BIB",
        message: `Reference entry parsed into refs.bib: ${t.slice(0, 60)}`,
        location: { nearestHeading: null, paraIndex: b.paraIndex },
        confidence: null,
        origin: "rule",
      });
      return false;
    }
    return true;
  });

  // ---- uncited plugin items → \nocite (R8.4.10)
  const citedIds = new Set(occurrences.flatMap((o) => o.itemIds));
  for (const item of itemsById.values()) {
    item.uncited = !citedIds.has(item.id);
  }

  // ---- kept bibliography text (R8.4.9): reference paragraphs stay verbatim in
  // the report; main.tex keeps them only when no \cite resolved (otherwise the
  // \bibliography{refs} path regenerates the list).
  const keptBibliographyText =
    referenceEntries.length > 0 && !hasResolvableCitations ? referenceEntries.map((e) => e.text) : null;

  const manuscript: Manuscript = {
    frontMatter: fm.frontMatter,
    body: body3,
    footnotes: parsed.footnotes,
    endnotes: parsed.endnotes,
    occurrences,
    items: [...itemsById.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
    figures,
    journalAdministrativeDropped: collectDroppedJournalAdmin(headings),
    keptBibliographyText,
  };
  // extraSections into front matter record
  manuscript.frontMatter.extraSections = extraSections;

  // ledger rows for figures with placeholders
  for (const f of figures) {
    if (f.placeholder) {
      ledger.add({
        kind: "placeholder",
        area: "figure",
        reasonCode: "FIGURE-PLACEHOLDER",
        message: f.placeholderReason ?? "figure placeholder",
        location: { nearestHeading: null, paraIndex: null },
        confidence: null,
        origin: "rule",
      });
    }
  }

  return { manuscript, nearDuplicates: merged.nearDuplicates };
}

/**
 * Replace a typed citation's rendered text inside a paragraph's runs with a
 * citation run (Phase 1 item 2). Offsets refer to textOfRuns(p.runs); only
 * text/link runs can carry the citation text. Returns false when the offsets
 * do not line up (the rendered text stays, evidence is preserved).
 */
function spliceCitationRun(p: ParagraphBlock, occ: CitationOccurrence, occurrenceIndex: number): boolean {
  const start = occ.offset;
  const end = start + occ.renderedText.length;
  if (start < 0 || end > textOfRuns(p.runs).length) return false;
  const runs = p.runs;
  let pos = 0;
  let inserted = false;
  const next: Run[] = [];
  for (const r of runs) {
    const len = r.kind === "text" || r.kind === "link" ? r.text.length : 1;
    const rs = pos;
    const re = pos + len;
    pos = re;
    if (re <= start || rs >= end) {
      next.push(r);
      continue;
    }
    if (r.kind !== "text" && r.kind !== "link") {
      // the citation text would overlap a non-text run — offsets disagree,
      // keep the source untouched rather than guessing
      return false;
    }
    const before = rs < start ? r.text.slice(0, start - rs) : "";
    const after = re > end ? r.text.slice(end - rs) : "";
    if (before) next.push({ ...r, text: before });
    if (rs <= start && start < re) {
      next.push({ kind: "citation", occurrenceIndex });
      inserted = true;
    }
    if (after) next.push({ ...r, text: after });
  }
  if (!inserted) return false;
  p.runs = next;
  return true;
}

function linkTypedToEntries(
  typed: { kind: string; numbers: number[]; families: string[]; years: string[] },
  entries: Array<{ id: string; fields: RefItem["fields"] }>,
): string[] {
  if (typed.kind === "bracket-num") {
    const ids: string[] = [];
    for (const n of typed.numbers) {
      const entry = entries[n - 1];
      if (entry) ids.push(entry.id);
    }
    return ids.length === typed.numbers.length && ids.length > 0 ? ids : [];
  }
  const ids: string[] = [];
  for (const entry of entries) {
    const fam = (entry.fields.authors[0]?.family ?? entry.fields.authors[0]?.literal ?? "").toLowerCase();
    for (const family of typed.families) {
      for (const year of typed.years) {
        const f = family.toLowerCase();
        if (fam && (fam === f || fam.endsWith(f) || f.endsWith(fam)) && entry.fields.year === year.replace(/[a-z]$/, "")) {
          if (!ids.includes(entry.id)) ids.push(entry.id);
        }
      }
    }
  }
  return ids;
}

function mapEntryType(cslType: string | null): string {
  return cslTypeToEntryType(cslType);
}

/** Journal-administrative headings dropped from the body (R8.3.1). */
function collectDroppedJournalAdmin(headings: HeadingBlock[]): string[] {
  const RE =
    /^(article info|article history|received|revised|accepted|published|keywords?|abstract|highlights|graphical abstract|投稿|收稿|录用|发表|摘要|关键字|关键词|تاريخ المقال|استلام|قبول|الكلمات المفتاحية|الملخص)$/i;
  return headings.filter((h) => RE.test(h.text.trim())).map((h) => h.text);
}

export type { FigureInfo, FootnoteDef };
export { detectCaption };
