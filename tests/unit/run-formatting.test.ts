/**
 * Run-level formatting fidelity (Phase 1 item 1):
 *   - w:vertAlign superscript/subscript is kept (10^6, H2O)
 *   - bold + italic is rendered as bold italic (not bold only)
 *   - underline, small caps and strikethrough are kept
 *   - w:sym runs are converted, not silently dropped (Symbol-font encoding
 *     table; decorative fonts drop with a ledger row, P4)
 */

import { describe, it, expect } from "vitest";
import { OoxmlPackage } from "../../src/core/ooxml/package.js";
import { Ledger } from "../../src/core/model/ir.js";
import { parseDocument } from "../../src/core/parser.js";
import { buildDocx } from "../helpers/docx-builder.js";
import { textOfRuns } from "../../src/core/util/doc.js";

function runsOf(docx: Uint8Array) {
  const pkg = OoxmlPackage.open(docx);
  const ledger = new Ledger();
  const parsed = parseDocument(pkg, ledger);
  const paras = parsed.body.filter((b) => b.kind === "para");
  return { paras, ledger, parsed };
}

describe("run formatting fidelity", () => {
  it("keeps superscript runs (10^6)", () => {
    const docx = buildDocx({
      paras: [
        { runs: [{ text: "10" }, { text: "6", vertAlign: "superscript" }] },
      ],
    });
    const { paras } = runsOf(docx);
    const runs = paras[0]!.runs;
    expect(textOfRuns(runs)).toBe("106");
    expect(runs[1]).toMatchObject({ kind: "text", text: "6", sup: true });
  });

  it("keeps subscript runs (H2O)", () => {
    const docx = buildDocx({
      paras: [
        { runs: [{ text: "H" }, { text: "2", vertAlign: "subscript" }, { text: "O" }] },
      ],
    });
    const { paras } = runsOf(docx);
    const runs = paras[0]!.runs;
    expect(runs[1]).toMatchObject({ kind: "text", text: "2", sub: true });
    expect(runs[2]).toMatchObject({ kind: "text", text: "O", sub: false, sup: false });
  });

  it("renders bold + italic as both, not bold only", () => {
    // trailing plain run keeps the paragraph out of bold-only heading promotion
    const docx = buildDocx({
      paras: [{ runs: [{ text: "both", bold: true, italic: true }, { text: " and more context here" }] }],
    });
    const { paras } = runsOf(docx);
    const run = paras[0]!.runs[0]!;
    expect(run).toMatchObject({ kind: "text", text: "both", bold: true, italic: true });
  });

  it("keeps underline", () => {
    const docx = buildDocx({
      paras: [{ runs: [{ text: "underlined", underline: "single" }] }],
    });
    const { paras } = runsOf(docx);
    expect(paras[0]!.runs[0]).toMatchObject({ kind: "text", text: "underlined", underline: true });
  });

  it("keeps small caps", () => {
    const docx = buildDocx({
      paras: [{ runs: [{ text: "sc text", smallCaps: true }] }],
    });
    const { paras } = runsOf(docx);
    expect(paras[0]!.runs[0]).toMatchObject({ kind: "text", text: "sc text", smallCaps: true });
  });

  it("keeps strikethrough and drops none-valued flags", () => {
    const docx = buildDocx({
      paras: [
        { runs: [{ text: "gone", strike: true }, { text: "plain", strike: false }] },
      ],
    });
    const { paras } = runsOf(docx);
    expect(paras[0]!.runs[0]).toMatchObject({ kind: "text", text: "gone", strike: true });
    expect(paras[0]!.runs[1]).toMatchObject({ kind: "text", text: "plain", strike: false });
  });

  it("converts Symbol-font w:sym runs to their Unicode character", () => {
    // <w:sym w:font="Symbol" w:char="F044"/> — Symbol encoding 0x44 = ∂ (U+2202)
    const docx = buildDocx({
      paras: [{ runs: [{ sym: { font: "Symbol", char: "F044" } }, { text: "f" }] }],
    });
    const { paras } = runsOf(docx);
    expect(textOfRuns(paras[0]!.runs)).toBe("∂f");
  });

  it("drops decorative-font w:sym with a ledger row, never invents a glyph", () => {
    // Wingdings F041 has no Unicode equivalent — keep the source invisible
    // but account for the drop (P2/P4).
    const docx = buildDocx({
      paras: [{ runs: [{ sym: { font: "Wingdings", char: "F041" } }, { text: "after" }] }],
    });
    const { paras, ledger } = runsOf(docx);
    expect(textOfRuns(paras[0]!.runs)).toBe("after");
    expect(ledger.all.some((e) => e.reasonCode === "DROP-SYM")).toBe(true);
  });
});
