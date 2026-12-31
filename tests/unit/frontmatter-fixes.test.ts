/**
 * Phase 1 item 7: front-matter recovery fixes.
 *   - the abstract is not printed twice (body paras are consumed);
 *   - multi-paragraph abstracts are kept whole;
 *   - inline "Abstract: …" paragraphs are recognized;
 *   - single-character keywords ("R") survive;
 *   - corresponding-author/email lines are never parsed as authors;
 *   - Unicode superscript markers are stripped from names and drive
 *     author→affiliation links.
 */

import { describe, it, expect } from "vitest";
import { OoxmlPackage } from "../../src/core/ooxml/package.js";
import { Ledger } from "../../src/core/model/ir.js";
import { parseDocument } from "../../src/core/parser.js";
import { assembleManuscript } from "../../src/core/pipeline.js";
import { getTarget } from "../../src/core/targets/targets.js";
import { renderManuscript } from "../../src/core/render/renderer.js";
import { buildDocx } from "../helpers/docx-builder.js";

function pipeline(paras: Array<{ text: string; style?: string; bold?: boolean }>) {
  const docx = buildDocx({ paras });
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
  return { fm: manuscript.frontMatter, render, manuscript };
}

describe("front matter (Phase 1 item 7)", () => {
  it("does not print the abstract twice", () => {
    const { render } = pipeline([
      { text: "Study title", style: "Title" },
      { text: "Alice Rendered" },
      { text: "University of Cairo" },
      { text: "Abstract", style: "Normal", bold: true },
      { text: "We study galaxy morphology in depth." },
      { text: "Keywords: galaxies" },
      { text: "Introduction", style: "Heading1" },
      { text: "Body text about galaxies." },
    ]);
    const count = render.mainTex.split("We study galaxy morphology in depth.").length - 1;
    expect(count).toBe(1);
  });

  it("keeps a multi-paragraph abstract whole", () => {
    const { fm } = pipeline([
      { text: "Study title", style: "Title" },
      { text: "Alice Rendered" },
      { text: "University of Cairo" },
      { text: "Abstract", style: "Normal", bold: true },
      { text: "First paragraph of the abstract with a substantial amount of running text so that its length clearly exceeds the two-hundred-and-twenty character threshold used by the single-paragraph heuristic, and it closes with a proper full stop at the end." },
      { text: "Second paragraph of the abstract with another complete sentence delivering the final conclusion of the study." },
      { text: "Keywords: galaxies" },
      { text: "Introduction", style: "Heading1" },
    ]);
    expect(fm.abstract).toContain("First paragraph of the abstract");
    expect(fm.abstract).toContain("Second paragraph of the abstract");
    expect(fm.abstract).toContain("conclusion of the study");
  });

  it("recognizes an inline Abstract: paragraph", () => {
    const { fm, render } = pipeline([
      { text: "Study title", style: "Title" },
      { text: "Alice Rendered" },
      { text: "University of Cairo" },
      { text: "Abstract: We study galaxy morphology with deep learning and reach ninety-two percent accuracy on the benchmark set." },
      { text: "Keywords: galaxies" },
      { text: "Introduction", style: "Heading1" },
    ]);
    expect(fm.abstract).toContain("We study galaxy morphology");
    expect(render.mainTex).not.toContain("Abstract: We study galaxy morphology");
  });

  it("keeps single-character keywords like R", () => {
    const { fm } = pipeline([
      { text: "Study title", style: "Title" },
      { text: "Alice Rendered" },
      { text: "University of Cairo" },
      { text: "Abstract", style: "Normal", bold: true },
      { text: "We study statistics." },
      { text: "Keywords: R, statistics, galaxies" },
      { text: "Introduction", style: "Heading1" },
    ]);
    expect(fm.keywords).toContain("R");
    expect(fm.keywords).toContain("statistics");
  });

  it("never parses the corresponding-author/email line as an author", () => {
    const { fm } = pipeline([
      { text: "Study title", style: "Title" },
      { text: "Alice Rendered, Bob Chen" },
      { text: "University of Cairo" },
      { text: "Abstract", style: "Normal", bold: true },
      { text: "We study statistics." },
      { text: "Correspondence: waleed@example.edu.eg" },
      { text: "Keywords: statistics" },
      { text: "Introduction", style: "Heading1" },
    ]);
    const literals = fm.authors.map((a) => a.literal.toLowerCase());
    expect(literals.some((l) => l.includes("correspond"))).toBe(false);
    expect(literals.some((l) => l.includes("example.edu"))).toBe(false);
    expect(fm.authors.some((a) => a.given?.includes("Alice"))).toBe(true);
  });

  it("strips Unicode superscript markers from names and links affiliations by them", () => {
    const { fm } = pipeline([
      { text: "Study title", style: "Title" },
      { text: "Alice Rendered\u00B9, Bob Chen\u00B2" },
      { text: "\u00B9Department of Physics, University of Cairo" },
      { text: "\u00B2Department of Chemistry, University of Giza" },
      { text: "Abstract", style: "Normal", bold: true },
      { text: "We study statistics." },
      { text: "Keywords: statistics" },
      { text: "Introduction", style: "Heading1" },
    ]);
    expect(fm.authors.length).toBe(2);
    // given/family (what the renderer emits) carry no superscript marks;
    // the literal field stays as written per P4
    expect(fm.authors[0]!.family).toBe("Rendered");
    expect(fm.authors[1]!.family).toBe("Chen");
    expect(fm.authorAffiliations[0]).toContain(0);
    expect(fm.authorAffiliations[1]).toContain(1);
    for (const aff of fm.affiliations) {
      expect(aff.literal).not.toMatch(/[\u00B9\u00B2\u00B3]/);
    }
  });
});

describe("front matter (Phase 1 item 8)", () => {
  it("attaches the corresponding author's email and marks them", () => {
    const { fm } = pipeline([
      { text: "Study title", style: "Title" },
      { text: "Alice Rendered, Bob Chen" },
      { text: "University of Cairo" },
      { text: "Abstract", style: "Normal", bold: true },
      { text: "We study statistics." },
      { text: "Corresponding author: Alice Rendered, alice.rendered@cairo.edu.eg" },
      { text: "Keywords: statistics" },
      { text: "Introduction", style: "Heading1" },
    ]);
    const alice = fm.authors.find((a) => a.family === "Rendered");
    expect(alice).toBeDefined();
    expect(alice!.email).toBe("alice.rendered@cairo.edu.eg");
    expect(alice!.corresponding).toBe(true);
  });

  it("does not consume prose paragraphs that merely start with Research/Article/Letter", () => {
    const { fm, render } = pipeline([
      { text: "Study title", style: "Title" },
      { text: "Alice Rendered" },
      { text: "University of Cairo" },
      { text: "Abstract", style: "Normal", bold: true },
      { text: "We study statistics." },
      { text: "Research on galaxy morphology spans many decades of careful observation and theory building." },
      { text: "Keywords: statistics" },
      { text: "Introduction", style: "Heading1" },
    ]);
    expect(fm.articleType).toBeNull();
    expect(render.mainTex).toContain("Research on galaxy morphology");
  });

  it("still recognizes short standalone article-type labels", () => {
    const { fm } = pipeline([
      { text: "Original Article" },
      { text: "Study title", style: "Title" },
      { text: "Alice Rendered" },
      { text: "University of Cairo" },
      { text: "Abstract", style: "Normal", bold: true },
      { text: "We study statistics." },
      { text: "Keywords: statistics" },
      { text: "Introduction", style: "Heading1" },
    ]);
    expect(fm.articleType).toBe("Original Article");
  });

  it("marks equal contribution for the named authors, not blindly the first two", () => {
    const { fm } = pipeline([
      { text: "Study title", style: "Title" },
      { text: "Alice Rendered, Bob Chen, Sara Al-Amin" },
      { text: "University of Cairo" },
      { text: "Bob Chen and Sara Al-Amin contributed equally to this work." },
      { text: "Abstract", style: "Normal", bold: true },
      { text: "We study statistics." },
      { text: "Keywords: statistics" },
      { text: "Introduction", style: "Heading1" },
    ]);
    expect(fm.authors[0]!.equalContribution).toBe(false);
    expect(fm.authors[1]!.equalContribution).toBe(true);
    expect(fm.authors[2]!.equalContribution).toBe(true);
  });

  it("falls back to the first two authors only for generic phrasing", () => {
    const { fm } = pipeline([
      { text: "Study title", style: "Title" },
      { text: "Alice Rendered, Bob Chen" },
      { text: "University of Cairo" },
      { text: "These authors contributed equally to this work." },
      { text: "Abstract", style: "Normal", bold: true },
      { text: "We study statistics." },
      { text: "Keywords: statistics" },
      { text: "Introduction", style: "Heading1" },
    ]);
    expect(fm.authors[0]!.equalContribution).toBe(true);
    expect(fm.authors[1]!.equalContribution).toBe(true);
  });
});
