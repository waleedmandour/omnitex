/**
 * Phase 1 item 2: every citation path must reach \cite.
 *   - typed [n] / (Author, year) text in the body becomes \citep when the
 *     reference list resolves the entry;
 *   - reference-list lines never count as citations of themselves (otherwise
 *     the entry is "cited" and \nocite is skipped, so bibtex drops it);
 *   - Mendeley Cite w:sdt citations become citation runs, not plain text.
 */

import { describe, it, expect } from "vitest";
import { OoxmlPackage } from "../../src/core/ooxml/package.js";
import { Ledger } from "../../src/core/model/ir.js";
import { parseDocument } from "../../src/core/parser.js";
import { assembleManuscript } from "../../src/core/pipeline.js";
import { getTarget } from "../../src/core/targets/targets.js";
import { renderManuscript } from "../../src/core/render/renderer.js";
import { buildDocx, zoteroInstruction } from "../helpers/docx-builder.js";

function pipeline(docx: Uint8Array) {
  const pkg = OoxmlPackage.open(docx);
  const ledger = new Ledger();
  const parsed = parseDocument(pkg, ledger);
  const { manuscript } = assembleManuscript(pkg, ledger, parsed);
  const target = getTarget("generic-article")!;
  const render = renderManuscript(manuscript, target, {
    ledger,
    bookmarks: parsed.bookmarks,
    figureExt: () => "png",
    refLabel: () => null,
  });
  return { manuscript, render, ledger };
}

function mendeleyTag(json: unknown): string {
  return "MENDELEY_CITATION_v3_" + Buffer.from(JSON.stringify(json), "utf-8").toString("base64");
}

describe("typed citations become \\cite", () => {
  it("replaces a body [n] with \\citep against the reference list", () => {
    const docx = buildDocx({
      paras: [
        { text: "Study of galaxies", style: "Title" },
        { text: "Introduction", style: "Heading1" },
        { text: "Prior work [1] established the baseline." },
        { text: "References", style: "Heading2" },
        { text: "[1] A. B. Smith and C. D. Jones, \"Baseline galaxy study,\" Journal of Examples, vol. 12, no. 3, pp. 45-67, 2020." },
        { text: "[2] L. Petit, \"Other work,\" Journal of Examples, vol. 13, no. 1, pp. 10-20, 2021." },
      ],
    });
    const { manuscript, render } = pipeline(docx);
    const smith = manuscript.items.find((i) => i.fields.authors.some((a) => a.family === "Smith"));
    expect(smith).toBeDefined();
    const occ = manuscript.occurrences.find((o) => o.family === "typed");
    expect(occ).toBeDefined();
    expect(occ!.itemIds).toContain(smith!.id);
    expect(render.mainTex).toContain(`\\citep{${smith!.key}}`);
    expect(render.mainTex).not.toContain("Prior work [1]");
  });

  it("replaces a body (Author, year) with \\citep", () => {
    const docx = buildDocx({
      paras: [
        { text: "Study of galaxies", style: "Title" },
        { text: "Introduction", style: "Heading1" },
        { text: "The effect is well known (Smith and Jones, 2020) in the literature." },
        { text: "References", style: "Heading2" },
        { text: "[1] A. B. Smith and C. D. Jones, \"Baseline galaxy study,\" Journal of Examples, vol. 12, no. 3, pp. 45-67, 2020." },
      ],
    });
    const { manuscript, render } = pipeline(docx);
    const occ = manuscript.occurrences.find((o) => o.family === "typed");
    expect(occ).toBeDefined();
    expect(occ!.itemIds.length).toBeGreaterThan(0);
    expect(render.mainTex).toMatch(/\\citep\{[a-z]+\d{4}baseline\}/);
    expect(render.mainTex).not.toContain("(Smith and Jones, 2020)");
  });

  it("reference-list lines do not cite themselves — uncited entries get \\nocite", () => {
    // Shipped-example shape: a plugin citation resolves the bibliography, and
    // the only Smith & Jones mention is the reference entry itself. With the
    // self-citation bug the entry counted as cited, no \nocite was emitted,
    // and bibtex silently dropped it from the printed bibliography.
    const docx = buildDocx({
      paras: [
        { text: "Study of galaxies", style: "Title" },
        { text: "Introduction", style: "Heading1" },
        { runs: [{ text: "Galaxy morphology matters. " }, { citation: zoteroInstruction() }, { text: " established the baseline." }] },
        { text: "References", style: "Heading2" },
        { text: "[1] A. B. Smith and C. D. Jones, \"Baseline galaxy study,\" Journal of Examples, vol. 12, no. 3, pp. 45-67, 2020." },
      ],
    });
    const { manuscript, render } = pipeline(docx);
    const smith = manuscript.items.find((i) => i.fields.authors.some((a) => a.family === "Smith"));
    expect(smith).toBeDefined();
    expect(smith!.uncited).toBe(true);
    expect(render.mainTex).toContain(`\\nocite{${smith!.key}}`);
    // and the reference list itself is not scanned as citing
    const typed = manuscript.occurrences.filter((o) => o.family === "typed");
    expect(typed.length).toBe(0);
  });
});

describe("Mendeley Cite sdt citations become \\cite", () => {
  it("inserts a citation run for a w:sdt Mendeley citation", () => {
    const payload = {
      citationItems: [
        {
          itemData: {
            type: "article-journal",
            title: "Mendeley-based study",
            author: [{ family: "Mendeley", given: "M." }],
            issued: { "date-parts": [[2022]] },
            "container-title": "Journal of Examples",
          },
        },
      ],
      mendeley: { formattedCitation: "(Mendeley, 2022)" },
    };
    const docx = buildDocx({
      paras: [
        { text: "Study of galaxies", style: "Title" },
        { text: "Introduction", style: "Heading1" },
        { text: "Recent results " },
        { text: "are promising." },
      ],
      sdtCites: [{ paraIndex: 2, tag: mendeleyTag(payload), rendered: "(Mendeley, 2022)" }],
    });
    const { manuscript, render } = pipeline(docx);
    const occ = manuscript.occurrences.find((o) => o.family === "mendeley-cite");
    expect(occ).toBeDefined();
    expect(occ!.itemIds.length).toBe(1);
    const key = manuscript.items.find((i) => i.id === occ!.itemIds[0])?.key;
    expect(key).toBeDefined();
    expect(render.mainTex).toContain(`\\citep{${key}}`);
    expect(render.mainTex).not.toContain("(Mendeley, 2022)");
  });
});
