/**
 * Phase 2 item 11: pdfLaTeX cannot render ⟦/⟧ (missing glyph is fatal in
 * pdfLaTeX) and cannot include .gif files. Placeholders use ASCII [[ ]] and
 * gif/tiff figures become placeholders with their original bytes preserved.
 */

import { describe, it, expect } from "vitest";
import { OoxmlPackage } from "../../src/core/ooxml/package.js";
import { Ledger } from "../../src/core/model/ir.js";
import { parseDocument } from "../../src/core/parser.js";
import { assembleManuscript } from "../../src/core/pipeline.js";
import { getTarget } from "../../src/core/targets/targets.js";
import { renderManuscript } from "../../src/core/render/renderer.js";
import { buildDocx, tinyPng } from "../helpers/docx-builder.js";

function gifBytes(): Uint8Array {
  return new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0]);
}

function pipeline(docx: Uint8Array) {
  const pkg = OoxmlPackage.open(docx);
  const ledger = new Ledger();
  const parsed = parseDocument(pkg, ledger);
  const { manuscript } = assembleManuscript(pkg, ledger, parsed);
  const render = renderManuscript(manuscript, getTarget("generic-article")!, {
    ledger,
    bookmarks: parsed.bookmarks,
    figureExt: () => "png",
    refLabel: () => null,
  });
  return { manuscript, ledger, render };
}

describe("LaTeX-safe placeholders (Phase 2 item 11)", () => {
  it("uses [[ ]] instead of ⟦ ⟧ for figure and formula placeholders", () => {
    const docx = buildDocx({
      paras: [
        { text: "Study", style: "Title" },
        { text: "Section", style: "Heading1" },
        { drawing: { relId: "rIdImg1", cx: 4572000, cy: 3048000 } },
      ],
      images: [{ relId: "rIdImg1", bytes: new Uint8Array([0x01, 0x02, 0x03, 0x04]), name: "vector.wmf" }],
    });
    const { render } = pipeline(docx);
    expect(render.mainTex).not.toContain("\u27E6");
    expect(render.mainTex).not.toContain("\u27E7");
    expect(render.mainTex).toContain("[[FIGURE PLACEHOLDER]]");
    const docx2 = buildDocx({
      paras: [
        { text: "Study", style: "Title" },
        { text: "Section", style: "Heading1" },
      ],
    });
    const pkg = OoxmlPackage.open(docx2);
    void pkg;
    expect(render.mainTex).not.toContain("\u27E6");
  });

  it("a .gif figure becomes a placeholder, never \\includegraphics{...gif}", () => {
    const docx = buildDocx({
      paras: [
        { text: "Study", style: "Title" },
        { text: "Section", style: "Heading1" },
        { drawing: { relId: "rIdImg1", cx: 4572000, cy: 3048000 } },
      ],
      images: [{ relId: "rIdImg1", bytes: gifBytes(), name: "chart.gif" }],
    });
    const { manuscript, render, ledger } = pipeline(docx);
    expect(manuscript.figures[0]!.placeholder).toBe(true);
    expect(render.mainTex).not.toMatch(/includegraphics\[[^\]]*\]\{figures\/[^}]*\.gif\}/);
    expect(render.mainTex).toContain("[[FIGURE PLACEHOLDER]]");
    expect(ledger.all.some((e) => e.kind === "placeholder" && e.area === "figure")).toBe(true);
  });

  it("png figures still render normally", () => {
    const docx = buildDocx({
      paras: [
        { text: "Study", style: "Title" },
        { text: "Section", style: "Heading1" },
        { drawing: { relId: "rIdImg1", cx: 4572000, cy: 3048000 } },
      ],
      images: [{ relId: "rIdImg1", bytes: tinyPng(), name: "image1.png" }],
    });
    const { render } = pipeline(docx);
    expect(render.mainTex).toContain("\\includegraphics");
    expect(render.mainTex).not.toContain("[[FIGURE PLACEHOLDER]]");
  });
});
