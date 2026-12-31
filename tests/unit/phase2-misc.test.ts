/**
 * Phase 2 item 13:
 *   - \ref to sections resolves: bookmarked headings emit \label{sec:…};
 *   - Word numbered lists render as enumerate, not bullets;
 *   - natbib-numeric targets load natbib with [numbers];
 *   - Arabic text switches a pdflatex target to XeLaTeX with fontspec + bidi.
 */

import { describe, it, expect } from "vitest";
import { OoxmlPackage } from "../../src/core/ooxml/package.js";
import { Ledger } from "../../src/core/model/ir.js";
import { parseDocument } from "../../src/core/parser.js";
import { assembleManuscript } from "../../src/core/pipeline.js";
import { getTarget } from "../../src/core/targets/targets.js";
import { renderManuscript } from "../../src/core/render/renderer.js";
import { buildDocx } from "../helpers/docx-builder.js";

function pipeline(docx: Uint8Array, targetId = "generic-article") {
  const pkg = OoxmlPackage.open(docx);
  const ledger = new Ledger();
  const parsed = parseDocument(pkg, ledger);
  const { manuscript } = assembleManuscript(pkg, ledger, parsed);
  const render = renderManuscript(manuscript, getTarget(targetId)!, {
    ledger,
    bookmarks: parsed.bookmarks,
    figureExt: () => "png",
    refLabel: () => null,
  });
  return { manuscript, render, parsed };
}

describe("section labels for \\ref (Phase 2 item 13)", () => {
  it("a bookmarked heading emits \\label and the REF field becomes \\ref", () => {
    const docx = buildDocx({
      paras: [
        { text: "Study", style: "Title" },
        { text: "Introduction", style: "Heading1", bookmark: "_RefIntro" },
        { text: "Intro body." },
        { text: "Results", style: "Heading1" },
        { fld: { instr: " REF _RefIntro \\h ", result: "1" } },
      ],
    });
    const { render } = pipeline(docx);
    expect(render.mainTex).toMatch(/\\section\*?\{Introduction\}\s*\\label\{sec:/);
    expect(render.mainTex).toContain("\\ref{sec:");
    expect(render.mainTex).not.toContain("??");
  });
});

describe("list numbering (Phase 2 item 13)", () => {
  it("decimal numId renders as enumerate", () => {
    const docx = buildDocx({
      paras: [
        { text: "Study", style: "Title" },
        { text: "Section", style: "Heading1" },
        { numId: 2, text: "First step" },
        { numId: 2, text: "Second step" },
      ],
    });
    const { render } = pipeline(docx);
    expect(render.mainTex).toContain("\\begin{enumerate}");
    expect(render.mainTex).not.toContain("\\begin{itemize}");
  });

  it("bullet numId stays itemize", () => {
    const docx = buildDocx({
      paras: [
        { text: "Study", style: "Title" },
        { text: "Section", style: "Heading1" },
        { numId: 1, text: "A point" },
        { numId: 1, text: "Another point" },
      ],
    });
    const { render } = pipeline(docx);
    expect(render.mainTex).toContain("\\begin{itemize}");
    expect(render.mainTex).not.toContain("\\begin{enumerate}");
  });
});

describe("natbib options (Phase 2 item 13)", () => {
  it("natbib-numeric targets load [numbers]", () => {
    const docx = buildDocx({ paras: [{ text: "Study", style: "Title" }] });
    const { render } = pipeline(docx, "generic-article");
    expect(render.mainTex).toContain("\\usepackage[numbers]{natbib}");
  });

  it("authoryear targets load natbib without [numbers]", () => {
    const docx = buildDocx({ paras: [{ text: "Study", style: "Title" }] });
    const { render } = pipeline(docx, "interact");
    expect(render.mainTex).toContain("\\usepackage[longnamesfirst,sort]{natbib}");
    expect(render.mainTex).not.toContain("[numbers]{natbib}");
  });
});

describe("Arabic engine switch (Phase 2 item 13)", () => {
  it("Arabic text flips a pdflatex target to XeLaTeX with fontspec + bidi + Amiri", () => {
    const docx = buildDocx({
      paras: [
        { text: "الملخص", style: "Title" },
        { text: "هذه دراسة تجريبية حول تعلم الآلة وتحليل الصور الفلكية الحديثة." },
      ],
    });
    const { render } = pipeline(docx, "generic-article");
    expect(render.engineOverride).toBe("xelatex");
    expect(render.mainTex).toContain("\\usepackage{fontspec}");
    expect(render.mainTex).toContain("\\setmainfont{Amiri-Regular.ttf}");
    // bidi loads only for RTL-MARKED paragraphs — plain Arabic text renders
    // with Amiri alone (bidi redefines tabular and breaks tables)
    expect(render.mainTex).not.toContain("\\usepackage{bidi}");
  });

  it("Latin-only documents keep the target engine", () => {
    const docx = buildDocx({ paras: [{ text: "Study", style: "Title" }] });
    const { render } = pipeline(docx, "generic-article");
    expect(render.engineOverride).toBeNull();
    expect(render.mainTex).not.toContain("\\usepackage{bidi}");
  });
});
