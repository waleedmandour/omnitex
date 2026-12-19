/**
 * One shared field parser (R8.4.1): an iterative state machine over
 * w:fldChar begin/separate/end (nesting depth ≤ 64) plus w:fldSimple.
 * It concatenates w:instrText across runs and handles fields that start in one
 * paragraph and end in another.
 */

import type { XElement } from "../ooxml/xml-parser.js";
import { NS } from "../ooxml/package.js";

export const MAX_FIELD_DEPTH = 64;

export interface FieldInstance {
  /** Concatenated instruction text, e.g. " ADDIN ZOTERO_ITEM CSL_CITATION {...}". */
  instruction: string;
  /** Visible result text (runs between separate and end), as evidence. */
  resultText: string;
  /** The result-run elements (for evidence excerpts). */
  resultRuns: XElement[];
  /** 0 if the field began and ended in the same paragraph. */
  startParaIndex: number;
  endParaIndex: number;
  /** Character offset of the field start within its beginning paragraph. */
  startOffset: number;
  /** Nesting depth of the outermost field. */
  depth: number;
  /** w:fldSimple wrapper (instruction in the attribute). */
  simple: boolean;
  /** Base64 blobs found in w:fldData inside this field (EndNote payloads). */
  fldData: string[];
}

interface FieldFrame {
  instruction: string;
  resultText: string;
  resultRuns: XElement[];
  startParaIndex: number;
  startOffset: number;
  sawSeparate: boolean;
  depth: number;
  fldData: string[];
}

export interface FieldWalkOptions {
  /** Called with each paragraph's pre-order index before its runs are scanned. */
  paraIndexOf?: (p: XElement) => number;
}

/**
 * Walk a sequence of paragraph elements in document order and return every
 * field instance. Runs inside hyperlinks and smartTags are included; runs in
 * nested fields contribute to the enclosing field's instruction/result.
 */
export function parseFields(paragraphs: XElement[], opts: FieldWalkOptions = {}): FieldInstance[] {
  const out: FieldInstance[] = [];
  const stack: FieldFrame[] = [];

  for (const p of paragraphs) {
    const paraIndex = opts.paraIndexOf ? opts.paraIndexOf(p) : 0;
    let charOffset = 0;
    for (const run of allRunsDeep(p)) {
      // w:fldSimple is a complete field in one element.
      const simple = run.kind === "element" && (run).qname === "w:fldSimple"
        ? (run)
        : null;
      if (simple) {
        const instruction = simple.attrNs(NS.w, "instr") ?? "";
        out.push({
          instruction,
          resultText: simple.textContent,
          resultRuns: simple.children.filter((c): c is XElement => c.kind === "element"),
          startParaIndex: paraIndex,
          endParaIndex: paraIndex,
          startOffset: charOffset,
          depth: 1,
          simple: true,
          fldData: [],
        });
        continue;
      }
      if (run.kind !== "element") continue;
      const el = run;
      // instruction text
      for (const it of el.childrenOf("w:instrText")) {
        const frame = stack[stack.length - 1];
        if (frame) {
          frame.instruction += it.textContent;
        } else {
          // instrText outside a begin: malformed; ignore (Word repairs these).
        }
      }
      // base64 payloads (EndNote EN.CITE.DATA etc.)
      for (const fd of el.childrenOf("w:fldData")) {
        const frame = stack[stack.length - 1];
        const data = fd.attrNs(NS.w, "fldData");
        if (frame && data) frame.fldData.push(data);
      }
      // field characters
      for (const fc of el.childrenOf("w:fldChar")) {
        const type = fc.attrNs(NS.w, "fldCharType");
        if (type === "begin") {
          if (stack.length >= MAX_FIELD_DEPTH) {
            // Over-deep nesting: close everything (defensive; Word caps at 20).
            stack.length = 0;
            continue;
          }
          stack.push({
            instruction: "",
            resultText: "",
            resultRuns: [],
            startParaIndex: paraIndex,
            startOffset: charOffset,
            sawSeparate: false,
            depth: stack.length + 1,
            fldData: [],
          });
        } else if (type === "separate") {
          const frame = stack[stack.length - 1];
          if (frame) frame.sawSeparate = true;
        } else if (type === "end") {
          const frame = stack.pop();
          if (frame) {
            out.push({
              instruction: frame.instruction,
              resultText: frame.resultText,
              resultRuns: frame.resultRuns,
              startParaIndex: frame.startParaIndex,
              endParaIndex: paraIndex,
              startOffset: frame.startOffset,
              depth: frame.depth,
              simple: false,
              fldData: frame.fldData,
            });
          }
        }
      }
      // text + offset accounting
      for (const t of el.childrenOf("w:t")) {
        charOffset += t.textContent.length;
        const frame = stack[stack.length - 1];
        if (frame && frame.sawSeparate) {
          frame.resultText += t.textContent;
        }
      }
      const frame = stack[stack.length - 1];
      if (frame && frame.sawSeparate && el.qname === "w:r") frame.resultRuns.push(el);
    }
  }
  // Unclosed fields (damaged documents): emit what we have, flagged by depth>1 spans.
  while (stack.length > 0) {
    const frame = stack.pop()!;
    out.push({
      instruction: frame.instruction,
      resultText: frame.resultText,
      resultRuns: frame.resultRuns,
      startParaIndex: frame.startParaIndex,
      endParaIndex: frame.startParaIndex,
      startOffset: frame.startOffset,
      depth: frame.depth,
      simple: false,
      fldData: frame.fldData,
    });
  }
  return out;
}

/** All w:r descendants in document order, including through links/SDT content. */
function allRunsDeep(p: XElement): XElement[] {
  const runs: XElement[] = [];
  const stack: XElement[] = [p];
  while (stack.length > 0) {
    const el = stack.pop()!;
    for (const c of el.children) {
      if (c.kind !== "element") continue;
      if (c.qname === "w:r") {
        runs.push(c);
      } else if (
        c.qname === "w:hyperlink" ||
        c.qname === "w:smartTag" ||
        c.qname === "w:sdtContent" ||
        c.qname === "w:sdt" ||
        c.qname === "w:ins" ||
        c.qname === "w:sdtEndPr"
      ) {
        stack.push(c);
      } else if (c.qname === "w:fldSimple") {
        runs.push(c);
      }
    }
  }
  return runs;
}
