/**
 * The document parser (R8.3.11): walks word/document.xml once and produces the
 * IR. Tracked changes render as final view (w:del dropped + counted, w:ins
 * kept); comments are dropped with a ledger row; fields are handled inline
 * (citations via the shared extractor, REF/SEQ/HYPERLINK/TOC with their own
 * rules); drawings become figures with extent/srcRect/rotation; OLE objects
 * (Equation.DSMT4/KSEE3/3, MathType) become placeholder figures (E4).
 */

import type { OoxmlPackage} from "./ooxml/package.js";
import { NS, REL_TYPE, resolveRelPath } from "./ooxml/package.js";
import type { XElement } from "./ooxml/xml-parser.js";
import type {
  BibFields,
  BodyItem,
  CaptionInfo,
  FigureInfo,
  FootnoteDef,
  HeadingBlock,
  Ledger,
  ParagraphBlock,
  Run,
  TableBlock,
  TableCell,
  TableRowBlock,
} from "./model/ir.js";
import { decideHeading, makeHeading, typedNumber } from "./structure/headings.js";
import type { ExtractedOccurrence} from "./citations/extractors.js";
import { fieldOccurrence, mendeleySdtOccurrence, readWordSources } from "./citations/extractors.js";
import { ommlToLatex } from "./math/omml2latex.js";
import { srcRectToTrim, imageFormatOf } from "./images/images.js";
import { symCharToUnicode } from "./ooxml/sym-encoding.js";
import { excerpt } from "./util/misc.js";

export interface ParserResult {
  body: BodyItem[];
  frontMatterCandidates: ParagraphBlock[];
  figures: FigureInfo[];
  occurrences: ExtractedOccurrence[];
  footnotes: FootnoteDef[];
  endnotes: FootnoteDef[];
  bookmarks: Map<string, { kind: "fig" | "tab" | "eq" | "other"; paraIndex: number }>;
  stats: {
    paraCount: number;
    tableCount: number;
    deletedChars: number;
    commentCount: number;
    fieldCount: number;
    oleObjectCount: number;
    hyperlinkCount: number;
    listParaCount: number;
    bidiParaCount: number;
    droppedSymCount: number;
  };
  /** Families found by the citation extractors. */
  citationFamilies: Set<string>;
  diagnostics: string[];
}

export class DocumentParser {
  private paraCounter = -1;
  private tableCounter = 0;
  private figureCounter = 0;
  readonly stats: ParserResult["stats"] = {
    paraCount: 0,
    tableCount: 0,
    deletedChars: 0,
    commentCount: 0,
    fieldCount: 0,
    oleObjectCount: 0,
    hyperlinkCount: 0,
    listParaCount: 0,
    bidiParaCount: 0,
    droppedSymCount: 0,
  };
  readonly diagnostics: string[] = [];
  readonly bookmarks = new Map<string, { kind: "fig" | "tab" | "eq" | "other"; paraIndex: number }>();
  readonly figures: FigureInfo[] = [];
  readonly occurrences: ExtractedOccurrence[] = [];
  readonly footnotes: FootnoteDef[] = [];
  readonly endnotes: FootnoteDef[] = [];

  constructor(
    private readonly pkg: OoxmlPackage,
    private readonly ledger: Ledger,
  ) {}

  /** Word-source bibliography for CITATION fields (R8.4 Word sources row). */
  wordSources: Map<string, BibFields> = new Map();
  /** Class-level field stack: fields span runs (R8.4.1). */
  private fieldStack: Array<{ instruction: string; result: string; sawSep: boolean }> = [];
  /** numId → ordered? from word/numbering.xml (Phase 2 item 13). */
  private numberingFormats: Map<number, boolean> = new Map();

  /** Parse the main document body. */
  parse(): ParserResult["body"] {
    this.wordSources = readWordSources(this.pkg);
    this.numberingFormats = loadNumberingFormats(this.pkg);
    const doc = this.pkg.readXml(this.pkg.documentPath);
    const body = doc.child("w:body");
    if (!body) {
      throw new Error("document.xml has no body — file is damaged");
    }
    const items: BodyItem[] = [];
    for (const child of body.children) {
      if (child.kind !== "element") continue;
      if (child.qname === "w:p") {
        const parsed = this.parseParagraph(child, 0);
        if (parsed) items.push(parsed);
      } else if (child.qname === "w:tbl") {
        items.push(this.parseTable(child));
      } else if (child.qname === "w:sectPr" || child.qname === "w:bookmarkStart" || child.qname === "w:bookmarkEnd") {
        continue;
      } else if (child.qname === "w:sdt") {
        // Mendeley Cite citation sdt → a citation run (Phase 1 item 2);
        // other sdt content (e.g. bibliographies) keeps the old path.
        const occ = mendeleySdtOccurrence(child, 0);
        if (occ) {
          const paraIndex = this.nextParaIndex();
          this.stats.paraCount++;
          occ.paraIndex = paraIndex;
          this.occurrences.push(occ);
          items.push(this.makeCitationPara(paraIndex, this.occurrences.length - 1));
          continue;
        }
        for (const p of child.findAll("w:p")) {
          const parsed = this.parseParagraph(p, 0);
          if (parsed) items.push(parsed);
        }
      }
    }
    return items;
  }

  /** Global pre-order paragraph index (includes table-cell paragraphs). */
  private nextParaIndex(): number {
    return ++this.paraCounter;
  }

  /** A paragraph block holding exactly one citation run (body-level sdt). */
  private makeCitationPara(paraIndex: number, occurrenceIndex: number): ParagraphBlock {
    return {
      kind: "para",
      paraIndex,
      runs: [{ kind: "citation", occurrenceIndex }],
      styleId: null,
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

  /* ------------------------------------------------------------ paragraph -- */

  parseParagraph(p: XElement, _depth: number): ParagraphBlock | HeadingBlock | null {
    const paraIndex = this.nextParaIndex();
    this.stats.paraCount++;
    const pPr = p.childByLocal("pPr");
    const styleEl = pPr?.childByLocal("pStyle");
    const styleId = styleEl?.attrNs(NS.w, "val") ?? null;
    const outlineEl = pPr?.childByLocal("outlineLvl");
    const outlineLevel = outlineEl ? Number(outlineEl.attrNs(NS.w, "val")) : null;
    const numPr = pPr?.childByLocal("numPr");
    const numId = numPr?.childByLocal("numId")?.attrNs(NS.w, "val") ?? null;
    const ilvl = numPr?.childByLocal("ilvl")?.attrNs(NS.w, "val") ?? null;
    const listOrdered = numId !== null ? (this.numberingFormats.get(Number(numId)) ?? false) : null;
    const jc = pPr?.childByLocal("jc")?.attrNs(NS.w, "val") ?? null;
    const bidi = pPr?.childByLocal("bidi") !== null && pPr?.childByLocal("bidi") !== undefined;
    if (bidi) this.stats.bidiParaCount++;
    if (numId !== null) this.stats.listParaCount++;

    const runs = this.parseRuns(p, paraIndex);
    const maxFont = runs.reduce<number | null>((m, r) => {
      const sz = r.kind === "text" ? r.fontHalfPoints : null;
      if (sz !== null && sz !== undefined) {
        return m === null ? sz : Math.max(m, sz);
      }
      return m;
    }, null);
    const bookmark = firstBookmark(p);

    const text = runs.map(runText).join("").trim();
    const cap = detectCaption(text, styleId);

    const block: ParagraphBlock = {
      kind: "para",
      paraIndex,
      runs: runs.map(stripFont),
      styleId,
      outlineLevel,
      numId: numId !== null ? Number(numId) : null,
      ilvl: ilvl !== null ? Number(ilvl) : null,
      listOrdered,
      alignment: jc,
      bidi,
      lang: null,
      typedNumber: typedNumber(text),
      caption: cap,
      bookmarkName: bookmark,
      maxFontHalfPoints: maxFont,
    };

    // heading decision — paragraphs without real text (pure figure/math/citation
    // runs) are never headings; their markers like "[FIGURE]" are not words.
    const hasRealText = runs.some((r) => r.kind === "text" && (r.text ?? "").trim() !== "");
    const decision = !hasRealText
      ? { level: null, confidence: 0, origin: "rule" as const, numbered: false, typedNumber: null, boldOnly: false, reason: "no text runs" }
      : decideHeading(block, outlineLevel !== null && outlineLevel >= 0 && outlineLevel <= 5 ? outlineLevel : null);
    if (decision.level !== null && decision.confidence >= 0.35) {
      const heading = makeHeading(block, decision, text);
      if (bookmark) this.bookmarks.set(bookmark, { kind: "other", paraIndex });
      return heading;
    }

    // footnotes/endnotes/figure bookmarks
    if (cap && bookmark) {
      this.bookmarks.set(bookmark, { kind: cap.kind, paraIndex });
    }
    return block;
  }

  /* ----------------------------------------------------------------- runs -- */

  private parseRuns(p: XElement, paraIndex: number): RunImpl[] {
    const runs: RunImpl[] = [];
    this.walkRunContent(p, runs, paraIndex);
    return runs;
  }

  private walkRunContent(el: XElement, out: RunImpl[], paraIndex: number): void {
    for (const c of el.children) {
      if (c.kind !== "element") continue;
      switch (c.qname) {
        case "w:r":
          this.parseRun(c, out, paraIndex);
          break;
        case "w:hyperlink": {
          this.stats.hyperlinkCount++;
          const anchor = c.attrNs(NS.w, "anchor");
          const relId = c.attrNs(NS.r, "id");
          let url: string | null = null;
          if (relId) {
            const rel = this.pkg.resolveRel(this.pkg.documentPath, relId);
            if (rel && rel.external) url = rel.target;
          }
          const inner: RunImpl[] = [];
          this.walkRunContent(c, inner, paraIndex);
          const text = inner.map(runText).join("");
          if (url) {
            out.push({ kind: "link", text, url });
          } else if (anchor) {
            out.push({ kind: "cross-ref", bookmark: anchor, rendered: text, targetKind: "other" });
          } else {
            out.push(...inner);
          }
          break;
        }
        case "w:ins":
        case "w:moveTo":
          // tracked insertion: keep (final view)
          this.walkRunContent(c, out, paraIndex);
          break;
        case "w:del":
        case "w:moveFrom": {
          // tracked deletion: drop + count (final view)
          const text = c.findAll("w:delText").map((t) => t.textContent).join("");
          this.stats.deletedChars += text.length;
          break;
        }
        case "m:oMath": {
          const res = ommlToLatex(c);
          for (const d of res.diagnostics) this.diagnostics.push(d);
          out.push({
            kind: "math",
            latex: res.latex,
            display: false,
            placeholder: false,
            source: "omml",
            originalId: null,
            fontHalfPoints: null,
          });
          break;
        }
        case "m:oMathPara": {
          const oMath = c.child("m:oMath") ?? c.findAll("m:oMath")[0];
          if (oMath) {
            const res = ommlToLatex(oMath);
            for (const d of res.diagnostics) this.diagnostics.push(d);
            out.push({
              kind: "math",
              latex: res.latex,
              display: true,
              placeholder: false,
              source: "omml",
              originalId: null,
              fontHalfPoints: null,
            });
          }
          break;
        }
        case "w:drawing":
          this.parseDrawing(c, out, paraIndex);
          break;
        case "w:pict":
          this.parsePict(c, out, paraIndex);
          break;
        case "w:object":
          this.parseOleObject(c, out, paraIndex);
          break;
        case "w:footnoteReference":
        case "w:endnoteReference": {
          const id = c.attrNs(NS.w, "id");
          if (id) {
            out.push({
              kind: "footnote-ref",
              noteId: id,
              noteKind: c.qname === "w:footnoteReference" ? "footnote" : "endnote",
              fontHalfPoints: null,
            });
          }
          break;
        }
        case "w:commentRangeStart":
        case "w:commentRangeEnd":
          break;
        case "w:commentReference": {
          this.stats.commentCount++;
          break;
        }
        case "w:bookmarkStart": {
          const name = c.attrNs(NS.w, "name");
          if (name && !this.bookmarks.has(name)) {
            this.bookmarks.set(name, { kind: "other", paraIndex });
          }
          break;
        }
        case "w:smartTag":
        case "w:sdtContent":
          this.walkRunContent(c, out, paraIndex);
          break;
        case "w:sdt": {
          // Mendeley Cite citation sdt inline in a paragraph → citation run
          const occ = mendeleySdtOccurrence(c, paraIndex);
          if (occ) {
            occ.paraIndex = paraIndex;
            this.occurrences.push(occ);
            out.push({ kind: "citation", occurrenceIndex: this.occurrences.length - 1, fontHalfPoints: null });
            break;
          }
          this.walkRunContent(c, out, paraIndex);
          break;
        }
        case "w:fldSimple": {
          const instruction = c.attrNs(NS.w, "instr") ?? "";
          this.stats.fieldCount++;
          this.dispatchField(instruction, c.textContent, [], paraIndex, out, true);
          break;
        }
        default:
          // pPr/rPr/proofErr/bookmarkEnd/seps etc. — no content
          break;
      }
    }
  }

  private parseRun(r: XElement, out: RunImpl[], paraIndex: number): void {
    const rPr = r.childByLocal("rPr");
    const boldVal = rPr?.childByLocal("b")?.attrNs(NS.w, "val");
    const bold = rPr?.childByLocal("b") !== undefined && rPr?.childByLocal("b") !== null && boldVal !== "0" && boldVal !== "false";
    const italicVal = rPr?.childByLocal("i")?.attrNs(NS.w, "val");
    const italic = rPr?.childByLocal("i") !== undefined && rPr?.childByLocal("i") !== null && italicVal !== "0" && italicVal !== "false";
    const szEl = rPr?.childByLocal("sz");
    const fontHalfPoints = szEl ? Number(szEl.attrNs(NS.w, "val")) : null;
    const asciiFont = rPr?.childByLocal("rFonts")?.attrNs(NS.w, "ascii")?.toLowerCase() ?? "";
    const mono = asciiFont.includes("consol") || asciiFont.includes("courier");
    // Phase 1 (item 1): keep vertical alignment and the remaining character
    // formats instead of flattening them away.
    const vertAlign = rPr?.childByLocal("vertAlign")?.attrNs(NS.w, "val") ?? null;
    const sup = vertAlign === "superscript";
    const sub = vertAlign === "subscript";
    const uVal = rPr?.childByLocal("u")?.attrNs(NS.w, "val");
    const underline = uVal !== null && uVal !== undefined && uVal !== "none";
    const smallCaps = onOff(rPr?.childByLocal("smallCaps"));
    const strike = onOff(rPr?.childByLocal("strike"));

    for (const c of r.children) {
      if (c.kind !== "element") continue;
      switch (c.qname) {
        case "w:t": {
          const frame = this.fieldStack[this.fieldStack.length - 1];
          if (frame && frame.sawSep) {
            frame.result += c.textContent; // buffered until field type is known
          } else if (frame) {
            // text before separate is malformed; keep it (evidence)
            out.push({ kind: "text", text: c.textContent, bold, italic, mono, fontHalfPoints, sup, sub, underline, smallCaps, strike });
          } else {
            out.push({ kind: "text", text: c.textContent, bold, italic, mono, fontHalfPoints, sup, sub, underline, smallCaps, strike });
          }
          break;
        }
        case "w:sym": {
          // Symbol runs: map through the font's legacy encoding (Symbol font),
          // drop decorative fonts with a ledger row — never invent a glyph (P4).
          const font = c.attrNs(NS.w, "font");
          const hexChar = c.attrNs(NS.w, "char");
          const mapped = hexChar ? symCharToUnicode(font, hexChar) : { text: null };
          if (mapped.text !== null) {
            out.push({ kind: "text", text: mapped.text, bold, italic, mono, fontHalfPoints, sup, sub, underline, smallCaps, strike });
          } else {
            this.stats.droppedSymCount++;
            this.ledger.add({
              kind: "dropped",
              area: "text",
              reasonCode: "DROP-SYM",
              message: `Symbol run (font ${font ?? "unspecified"}, char ${hexChar ?? "?"}) has no Unicode equivalent and was dropped — insert the glyph as text if it is meaningful.`,
              location: { nearestHeading: null, paraIndex },
              confidence: null,
              origin: "rule",
            });
          }
          break;
        }
        case "w:tab":
          out.push({ kind: "text", text: "\t", bold: false, italic: false, mono: false, fontHalfPoints });
          break;
        case "w:br":
        case "w:cr":
          out.push({ kind: "text", text: "\n", bold: false, italic: false, mono: false, fontHalfPoints });
          break;
        case "w:fldChar": {
          const type = c.attrNs(NS.w, "fldCharType");
          if (type === "begin") {
            this.fieldStack.push({ instruction: "", result: "", sawSep: false });
          } else if (type === "separate") {
            const f = this.fieldStack[this.fieldStack.length - 1];
            if (f) f.sawSep = true;
          } else if (type === "end") {
            const f = this.fieldStack.pop();
            if (f) {
              this.stats.fieldCount++;
              this.dispatchField(f.instruction, f.result, [], paraIndex, out, false);
            }
          }
          break;
        }
        case "w:instrText": {
          const f = this.fieldStack[this.fieldStack.length - 1];
          if (f) f.instruction += c.textContent;
          break;
        }
        case "w:delText":
          // deleted text inside a run: dropped (counted)
          this.stats.deletedChars += c.textContent.length;
          break;
        case "w:footnoteReference":
        case "w:endnoteReference": {
          const id = c.attrNs(NS.w, "id");
          if (id) {
            out.push({
              kind: "footnote-ref",
              noteId: id,
              noteKind: c.qname === "w:footnoteReference" ? "footnote" : "endnote",
              fontHalfPoints: null,
            });
          }
          break;
        }
        case "w:drawing":
          this.parseDrawing(c, out, paraIndex);
          break;
        case "w:pict":
          this.parsePict(c, out, paraIndex);
          break;
        case "w:object":
          this.parseOleObject(c, out, paraIndex);
          break;
        case "m:oMath": {
          const res = ommlToLatex(c);
          for (const d of res.diagnostics) this.diagnostics.push(d);
          out.push({ kind: "math", latex: res.latex, display: false, placeholder: false, source: "omml", originalId: null, fontHalfPoints: null });
          break;
        }
        default:
          // unknown run children: no content
          break;
      }
    }
  }

  /** Route a parsed field to citations, cross-refs, captions or text (R8.3.7/R8.4). */
  private dispatchField(
    instruction: string,
    rendered: string,
    fldData: string[],
    paraIndex: number,
    out: RunImpl[],
    simple: boolean,
  ): void {
    const instr = instruction.trim();
    void simple;
    // Citation plugins go through the shared extractor path.
    const occ = fieldOccurrence(
      {
        instruction,
        resultText: rendered,
        resultRuns: [],
        startParaIndex: paraIndex,
        endParaIndex: paraIndex,
        startOffset: 0,
        depth: 1,
        simple,
        fldData,
      },
      this.wordSources,
      this.diagnostics,
    );
    if (occ.family !== "typed") {
      this.occurrences.push(occ);
      out.push({ kind: "citation", occurrenceIndex: this.occurrences.length - 1, fontHalfPoints: null });
      return;
    }
    // REF / PAGEREF → cross references (R8.3.7)
    const refMatch = instr.match(/^(?:REF|PAGEREF)\s+(\S+)/i);
    if (refMatch) {
      const bookmark = refMatch[1]!;
      const target = this.bookmarks.get(bookmark);
      const kind: "fig" | "tab" | "eq" | "other" = target ? target.kind : "other";
      out.push({ kind: "cross-ref", bookmark, rendered: rendered.trim(), targetKind: kind });
      return;
    }
    // SEQ inside captions: the rendered number is captured by caption detection.
    if (/^SEQ\b/i.test(instr)) {
      out.push({ kind: "text", text: rendered, bold: false, italic: false, mono: false, fontHalfPoints: null });
      return;
    }
    // TOC: drop with a ledger row (R8.3.1: Word TOC is regenerated by LaTeX).
    if (/^TOC\b/i.test(instr)) {
      this.ledger.add({
        kind: "dropped",
        area: "structure",
        reasonCode: "DROP-TOC",
        message: "Word table of contents dropped — LaTeX regenerates the table of contents from sectioning.",
        location: { nearestHeading: null, paraIndex },
        confidence: null,
        origin: "rule",
      });
      return;
    }
    // HYPERLINK field → link
    const hyperlinkMatch = instr.match(/^HYPERLINK\s+"([^"]+)"/i);
    if (hyperlinkMatch) {
      out.push({ kind: "link", text: rendered.trim(), url: hyperlinkMatch[1]! });
      return;
    }
    // Everything else (DATE, PAGE, SYMBOL…): keep the rendered text as evidence.
    out.push({ kind: "text", text: rendered, bold: false, italic: false, mono: false, fontHalfPoints: null });
  }

  /* --------------------------------------------------------------- images -- */

  private parseDrawing(drawing: XElement, out: RunImpl[], paraIndex: number): void {
    const anchor = drawing.child("wp:anchor") ?? drawing.child("wp:inline");
    if (!anchor) return;
    const extent = anchor.child("wp:extent");
    const cx = extent ? Number(extent.attr("cx")) : null;
    const cy = extent ? Number(extent.attr("cy")) : null;
    const srcRect = anchor.find("a:srcRect");
    const crop = srcRect
      ? srcRectToTrim({
          l: Number(srcRect.attr("l") ?? 0),
          t: Number(srcRect.attr("t") ?? 0),
          r: Number(srcRect.attr("r") ?? 0),
          b: Number(srcRect.attr("b") ?? 0),
        })
      : null;
    const rot = anchor.child("wp:simplePos") !== null ? anchor.attr("rot") : null;
    const blip = anchor.find("a:blip");
    const relId = blip?.attrNs(NS.r, "embed") ?? blip?.attrNs(NS.r, "link");
    const docPr = anchor.child("wp:docPr");
    const alt = docPr?.attr("descr") ?? null;
    let mediaPath: string | null = null;
    let ext = "";
    let bytes: Uint8Array | null = null;
    if (relId) {
      const rel = this.pkg.resolveRel(this.pkg.documentPath, relId);
      if (rel && !rel.external && rel.target && this.pkg.hasPart(rel.target)) {
        mediaPath = rel.target;
        ext = rel.target.split(".").pop() ?? "";
        try {
          bytes = this.pkg.readBytes(rel.target);
        } catch {
          bytes = null;
        }
      } else if (rel?.external) {
        this.ledger.add({
          kind: "placeholder",
          area: "figure",
          reasonCode: "FIG-EXTERNAL-IMAGE",
          message: `Image is an external link (${excerpt(rel.target)}) — linked images are not embedded in .docx files.`,
          location: { nearestHeading: null, paraIndex },
          confidence: null,
          origin: "rule",
        });
      }
    }
    this.pushFigure(out, paraIndex, { mediaPath, ext, cx, cy, alt, bytes, crop, rotation: rot !== null ? Number(rot) / 60000 : null });
  }

  private parsePict(pict: XElement, out: RunImpl[], paraIndex: number): void {
    // VML fallback (older Word/WPS): v:shape → v:imagedata r:id
    const imageData = pict.find("v:imagedata");
    const relId = imageData?.attrNs(NS.r, "id") ?? imageData?.attr("r:id");
    if (!relId) return;
    const rel = this.pkg.resolveRel(this.pkg.documentPath, relId);
    if (!rel || rel.external || !rel.target || !this.pkg.hasPart(rel.target)) return;
    let bytes: Uint8Array | null = null;
    try {
      bytes = this.pkg.readBytes(rel.target);
    } catch {
      bytes = null;
    }
    const ext = rel.target.split(".").pop() ?? "";
    const style = pict.child("v:shape")?.attr("style") ?? pict.child("v:rect")?.attr("style") ?? null;
    const wh = parseVmlSize(style);
    this.pushFigure(out, paraIndex, {
      mediaPath: rel.target,
      ext,
      cx: wh?.cx ?? null,
      cy: wh?.cy ?? null,
      alt: imageData?.attr("alt") ?? null,
      bytes,
      crop: null,
      rotation: null,
    });
  }

  private parseOleObject(obj: XElement, out: RunImpl[], paraIndex: number): void {
    this.stats.oleObjectCount++;
    // o:OLEObject ProgID tells us the editor (Equation.DSMT4 = MathType, KSEE3 = Hancom, .3 = legacy)
    const ole = obj.find("o:OLEObject");
    const progId = ole?.attr("ProgID") ?? "unknown";
    // the preview image (v:imagedata) is stored as a figure placeholder
    const imageData = obj.find("v:imagedata");
    const relId = imageData?.attrNs(NS.r, "id") ?? imageData?.attr("r:id");
    let bytes: Uint8Array | null = null;
    let ext = "";
    if (relId) {
      const rel = this.pkg.resolveRel(this.pkg.documentPath, relId);
      if (rel && !rel.external && this.pkg.hasPart(rel.target)) {
        ext = rel.target.split(".").pop() ?? "";
        try {
          bytes = this.pkg.readBytes(rel.target);
        } catch {
          bytes = null;
        }
      }
    }
    const reason = `OLE equation object (${progId}) cannot be decoded in v0.1 — placeholder emitted, original preview preserved`;
    this.ledger.add({
      kind: "placeholder",
      area: "math",
      reasonCode: "MATH-OLE-UNSUPPORTED",
      message: reason,
      location: { nearestHeading: null, paraIndex },
      confidence: null,
      origin: "rule",
    });
    this.pushFigure(
      out,
      paraIndex,
      { mediaPath: relId ? undefined : null, ext, cx: null, cy: null, alt: reason, bytes, crop: null, rotation: null },
      true,
      "omml" as const,
    );
  }

  private pushFigure(
    out: RunImpl[],
    paraIndex: number,
    spec: {
      mediaPath?: string | null | undefined;
      ext: string;
      cx: number | null;
      cy: number | null;
      alt: string | null;
      bytes: Uint8Array | null;
      crop: { l: number; t: number; r: number; b: number } | null;
      rotation: number | null;
    },
    placeholder = false,
    mathSource: "omml" | "ole" | "image" = "image",
  ): void {
    const figureId = `fig-${++this.figureCounter}`;
    const fmt = imageFormatOf(spec.ext, spec.bytes ?? undefined);
    // gif/tiff: LaTeX engines cannot include them directly (pdflatex fails on
    // .gif) — placeholder + preserved originals (Phase 2 item 11)
    const unsupported =
      fmt === "emf" || fmt === "wmf" || fmt === "svg" || fmt === "gif" || fmt === "tiff" || fmt === "unknown";
    const fig: FigureInfo = {
      figureId,
      captionText: null,
      mediaPath: spec.mediaPath ?? null,
      ext: spec.ext,
      widthEmu: spec.cx,
      heightEmu: spec.cy,
      alt: spec.alt,
      bytes: spec.bytes,
      placeholder: placeholder || unsupported,
      placeholderReason: placeholder
        ? spec.alt
        : unsupported
          ? `image format .${spec.ext} is not directly usable by LaTeX engines`
          : null,
      outputName: null,
      crop: spec.crop,
      rotation: spec.rotation,
    };
    this.figures.push(fig);
    if (mathSource === "ole") {
      out.push({ kind: "math", latex: "", display: false, placeholder: true, source: "ole", originalId: figureId, fontHalfPoints: null });
    } else {
      out.push({ kind: "image", figureId, fontHalfPoints: null });
    }
  }

  /* ---------------------------------------------------------------- tables -- */

  parseTable(tbl: XElement): TableBlock {
    const tableIndex = ++this.tableCounter;
    this.stats.tableCount++;
    const grid: number[] = [];
    const tblGrid = tbl.childByLocal("tblGrid");
    if (tblGrid) {
      for (const gc of tblGrid.childrenByLocal("gridCol")) {
        grid.push(Number(gc.attrNs(NS.w, "w")) || 0);
      }
    }
    const styleEl = tbl.childByLocal("tblPr")?.childByLocal("tblStyle");
    const rows: TableRowBlock[] = [];
    for (const tr of tbl.childrenOf("w:tr")) {
      const cells: TableCell[] = [];
      const trPr = tr.childByLocal("trPr");
      const header = trPr?.childByLocal("tblHeader") !== null && trPr?.childByLocal("tblHeader") !== undefined;
      for (const tc of tr.childrenOf("w:tc")) {
        const tcPr = tc.childByLocal("tcPr");
        const gridSpanEl = tcPr?.childByLocal("gridSpan");
        const vMergeEl = tcPr?.childByLocal("vMerge");
        const widthEl = tcPr?.childByLocal("tcW");
        const paras: ParagraphBlock[] = [];
        // direct children only — nested tables are handled below, not via findAll
        for (const child of tc.children) {
          if (child.kind !== "element") continue;
          if (child.qname === "w:p") {
            const parsed = this.parseParagraph(child, 0);
            if (parsed && parsed.kind === "para") paras.push(parsed);
            else if (parsed) {
              // headings inside cells render as bold text (R8.7.3)
              paras.push({
                kind: "para",
                paraIndex: parsed.paraIndex,
                runs: [{ kind: "text", text: (parsed).text, bold: true, italic: false, mono: false }],
                styleId: null,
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
              });
            }
          } else if (child.qname === "w:tbl") {
            // nested tables: flatten with a ledger row (R8.7.6)
            this.ledger.add({
              kind: "note",
              area: "table",
              reasonCode: "TABLE-NESTED-FLATTENED",
              message: "A nested table was flattened into its parent cell (LaTeX does not nest tabulars portably).",
              location: { nearestHeading: null, paraIndex: null },
              confidence: null,
              origin: "rule",
            });
            const nestedBlock = this.parseTable(child);
            for (const row of nestedBlock.rows) {
              for (const cell of row.cells) {
                paras.push(...cell.paragraphs);
              }
            }
          }
        }
        cells.push({
          paragraphs: paras,
          gridSpan: gridSpanEl ? Number(gridSpanEl.attrNs(NS.w, "val")) || 1 : 1,
          vMerge: vMergeEl ? ((vMergeEl.attrNs(NS.w, "val") ?? "continue") as "restart" | "continue") : null,
          widthTwips: widthEl ? Number(widthEl.attrNs(NS.w, "w")) || null : null,
        });
      }
      rows.push({ cells, header });
    }
    return { kind: "table", tableIndex, grid, rows, styleId: styleEl?.attrNs(NS.w, "val") ?? null, captionText: null };
  }

  /* ---------------------------------------------------------- foot/endnotes -- */

  parseNotes(): void {
    for (const [relType, target] of [
      [REL_TYPE.footnotes, "word/footnotes.xml"],
      [REL_TYPE.endnotes, "word/endnotes.xml"],
    ] as const) {
      void relType;
      try {
        const partPath = this.notePartPath(target);
        if (!partPath || !this.pkg.hasPart(partPath)) continue;
        const root = this.pkg.readXml(partPath);
        const isFootnotes = partPath.includes("footnotes");
        for (const note of root.findAll(isFootnotes ? "w:footnote" : "w:endnote")) {
          const id = note.attrNs(NS.w, "id");
          if (!id) continue;
          if (id === "0" || id === "-1" || id === "1") continue; // separators/continuations
          const runs: RunImpl[] = [];
          for (const notePara of note.childrenOf("w:p")) {
            this.walkRunContent(notePara, runs, this.nextParaIndex());
          }
          if (runs.length === 0) continue;
          const def: FootnoteDef = {
            noteId: id,
            noteKind: isFootnotes ? "footnote" : "endnote",
            runs: runs.map(stripFont),
          };
          if (isFootnotes) this.footnotes.push(def);
          else this.endnotes.push(def);
        }
      } catch {
        // missing notes parts are fine
      }
    }
  }

  private notePartPath(fallback: string): string | null {
    // resolve via relationship when present, else the conventional path
    const rel = [...this.pkg.partRels(this.pkg.documentPath).values()].find(
      (r) => !r.external && r.target.toLowerCase().includes(fallback.includes("footnotes") ? "footnotes" : "endnotes"),
    );
    if (rel) return resolveRelPath(this.pkg.documentPath, rel.target);
    return fallback;
  }
}

/* ------------------------------------------------------------------ types -- */

/** OOXML on/off element: present without val = on, val="0"/"false"/"off" = off. */
function onOff(el: XElement | null | undefined): boolean {
  if (!el) return false;
  const v = el.attrNs(NS.w, "val");
  return v !== "0" && v !== "false" && v !== "off";
}

/** Run as built by the parser before final stripping. */
interface RunImpl {
  kind: "text" | "math" | "citation" | "footnote-ref" | "image" | "link" | "cross-ref";
  text?: string;
  bold?: boolean;
  italic?: boolean;
  mono?: boolean;
  sup?: boolean;
  sub?: boolean;
  underline?: boolean;
  smallCaps?: boolean;
  strike?: boolean;
  fontHalfPoints?: number | null;
  latex?: string;
  display?: boolean;
  placeholder?: boolean;
  source?: "omml" | "ole" | "image";
  originalId?: string | null;
  occurrenceIndex?: number;
  noteId?: string;
  noteKind?: "footnote" | "endnote";
  figureId?: string;
  url?: string;
  bookmark?: string;
  rendered?: string;
  targetKind?: "fig" | "tab" | "eq" | "other";
}

function runText(r: RunImpl): string {
  switch (r.kind) {
    case "text":
      return r.text ?? "";
    case "link":
    case "cross-ref":
      return r.rendered ?? r.text ?? "";
    case "math":
      return r.placeholder ? "[FORMULA]" : "$";
    case "citation":
      return "";
    case "footnote-ref":
      return "[^]";
    case "image":
      return "[FIGURE]";
    default:
      return "";
  }
}

function stripFont(r: RunImpl): Run {
  switch (r.kind) {
    case "text":
      return {
        kind: "text",
        text: r.text ?? "",
        bold: !!r.bold,
        italic: !!r.italic,
        mono: !!r.mono,
        sup: !!r.sup,
        sub: !!r.sub,
        underline: !!r.underline,
        smallCaps: !!r.smallCaps,
        strike: !!r.strike,
      };
    case "math":
      return {
        kind: "math",
        latex: r.latex ?? "",
        display: !!r.display,
        placeholder: !!r.placeholder,
        source: r.source ?? "omml",
        originalId: r.originalId ?? null,
      };
    case "citation":
      return { kind: "citation", occurrenceIndex: r.occurrenceIndex ?? 0 };
    case "footnote-ref":
      return { kind: "footnote-ref", noteId: r.noteId ?? "", noteKind: r.noteKind ?? "footnote" };
    case "image":
      return { kind: "image", figureId: r.figureId ?? "" };
    case "link":
      return { kind: "link", text: r.text ?? "", url: r.url ?? "" };
    case "cross-ref":
      return { kind: "cross-ref", bookmark: r.bookmark ?? "", rendered: r.rendered ?? "", targetKind: r.targetKind ?? "other" };
    default:
      throw new Error(`unreachable run kind: ${(r).kind}`);
  }
}

function firstBookmark(p: XElement): string | null {
  // bookmark names live in w:name (w:val does not exist here)
  return p.find("w:bookmarkStart")?.attrNs(NS.w, "name") ?? null;
}

const ORDERED_NUM_FORMATS = new Set([
  "decimal", "decimalEnclosedCircle", "decimalEnclosedFullstop", "decimalEnclosedParen",
  "lowerLetter", "upperLetter", "lowerRoman", "upperRoman", "ordinal",
  "arabicAlpha", "hebrew1", "hebrew2", "arabicAbjad", "chineseCounting",
]);

/**
 * numId → ordered? from word/numbering.xml (Phase 2 item 13). Missing part or
 * unknown numId → unordered fallback (safe: itemize always compiles).
 */
function loadNumberingFormats(pkg: OoxmlPackage): Map<number, boolean> {
  const out = new Map<number, boolean>();
  try {
    if (!pkg.hasPart("word/numbering.xml")) return out;
    const root = pkg.readXml("word/numbering.xml");
    const abstractFormats = new Map<string, boolean>();
    for (const abs of root.childrenByLocal("abstractNum")) {
      const absId = abs.attrNs(NS.w, "abstractNumId");
      if (!absId) continue;
      const lvl0 = abs.findAllByLocal("lvl").find((l) => l.attrNs(NS.w, "ilvl") === "0") ?? abs.findAllByLocal("lvl")[0];
      const fmt = lvl0?.childByLocal("numFmt")?.attrNs(NS.w, "val") ?? null;
      abstractFormats.set(absId, fmt !== null && ORDERED_NUM_FORMATS.has(fmt));
    }
    for (const num of root.childrenByLocal("num")) {
      const numId = num.attrNs(NS.w, "numId");
      const absId = num.childByLocal("abstractNumId")?.attrNs(NS.w, "val");
      if (!numId || !absId) continue;
      const ordered = abstractFormats.get(absId);
      if (ordered !== undefined) out.set(Number(numId), ordered);
    }
  } catch {
    // a damaged numbering part degrades to unordered lists
  }
  return out;
}

function parseVmlSize(style: string | null): { cx: number | null; cy: number | null } | null {
  if (!style) return null;
  const w = style.match(/width\s*:\s*([\d.]+)pt/i);
  const h = style.match(/height\s*:\s*([\d.]+)pt/i);
  if (!w && !h) return null;
  const ptToEmu = 12700;
  return {
    cx: w ? Math.round(Number(w[1]) * ptToEmu) : null,
    cy: h ? Math.round(Number(h[1]) * ptToEmu) : null,
  };
}

/* ---------------------------------------------------------------- captions -- */

const CAPTION_RES: Array<{ re: RegExp; kind: "fig" | "tab" | "eq" }> = [
  { re: /^(?:figure|fig\.?)\s*(\d+)/i, kind: "fig" },
  { re: /^(?:table|tab\.?)\s*(\d+)/i, kind: "tab" },
  { re: /^(?:equation|eq\.?)\s*\(?(\d+)\)?/i, kind: "eq" },
  { re: /^(?:scheme|chart)\s*(\d+)/i, kind: "fig" },
  { re: /^图\s*(\d+)/u, kind: "fig" },
  { re: /^表\s*(\d+)/u, kind: "tab" },
  { re: /^式\s*\(?(\d+)\)?/u, kind: "eq" },
  { re: /^شكل\s*(\d+)/u, kind: "fig" },
  { re: /^جدول\s*(\d+)/u, kind: "tab" },
  { re: /^معادلة\s*\(?(\d+)\)?/u, kind: "eq" },
];

export function detectCaption(text: string, styleId: string | null): CaptionInfo | null {
  const captionStyle = styleId && /^(caption|标题)$/i.test(styleId);
  if (captionStyle) {
    for (const { re, kind } of CAPTION_RES) {
      const m = text.match(re);
      if (m) return { kind, number: m[1]!, text };
    }
    if (text.length > 0 && text.length < 400) return { kind: "fig", number: null, text };
  }
  for (const { re, kind } of CAPTION_RES) {
    const m = text.match(re);
    if (m && text.length < 400) return { kind, number: m[1]!, text };
  }
  return null;
}

/* ----------------------------------------------------------------- export -- */

export function parseDocument(pkg: OoxmlPackage, ledger: Ledger): ParserResult {
  const parser = new DocumentParser(pkg, ledger);
  const body = parser.parse();
  parser.parseNotes();
  // Mendeley Cite (w:sdt) citations are inserted inline as citation runs during
  // parsing (Phase 1 item 2); field citations were captured inline as well.
  return {
    body,
    frontMatterCandidates: body.filter((b): b is ParagraphBlock => b.kind === "para").slice(0, 40),
    figures: parser.figures,
    occurrences: parser.occurrences,
    footnotes: parser.footnotes,
    endnotes: parser.endnotes,
    bookmarks: parser.bookmarks,
    stats: parser.stats,
    citationFamilies: new Set(parser.occurrences.map((o) => o.family)),
    diagnostics: parser.diagnostics,
  };
}
