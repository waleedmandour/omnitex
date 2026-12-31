/**
 * Phase 2 item 10: \href must not be emitted without hyperref. elsarticle and
 * softwarex have empty static package lists and load nothing dynamically —
 * a link run produced "\href" in a preamble without hyperref.
 */

import { describe, it, expect } from "vitest";
import { Ledger } from "../../src/core/model/ir.js";
import type { Manuscript, ParagraphBlock } from "../../src/core/model/ir.js";
import { getTarget } from "../../src/core/targets/targets.js";
import { renderManuscript } from "../../src/core/render/renderer.js";

function paraWithLink(): ParagraphBlock {
  return {
    kind: "para",
    paraIndex: 0,
    runs: [
      { kind: "text", text: "See the ", bold: false, italic: false, mono: false },
      { kind: "link", text: "project page", url: "https://example.org/project" },
      { kind: "text", text: " for details.", bold: false, italic: false, mono: false },
    ],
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

function ms(): Manuscript {
  return {
    frontMatter: {
      title: "T", subtitle: null, authors: [], affiliations: [], authorAffiliations: [],
      abstract: null, keywords: [], articleType: null, runningTitle: null,
      extraSections: [], confidence: 0.9, origin: "rule",
    },
    body: [paraWithLink()],
    footnotes: [], endnotes: [], occurrences: [], items: [], figures: [],
    journalAdministrativeDropped: [], keptBibliographyText: null,
  };
}

describe("hyperref is loaded when links exist (Phase 2 item 10)", () => {
  for (const targetId of ["elsarticle", "softwarex", "sn-jnl", "interact", "generic-article"]) {
    it(`${targetId}: \\href comes with \\usepackage{hyperref}`, () => {
      const ledger = new Ledger();
      const render = renderManuscript(ms(), getTarget(targetId)!, {
        ledger,
        bookmarks: new Map(),
        figureExt: () => "png",
        refLabel: () => null,
      });
      expect(render.mainTex).toContain("\\href{https://example.org/project}");
      const preamble = render.mainTex.slice(0, render.mainTex.indexOf("\\begin{document}"));
      expect(preamble).toMatch(/\\usepackage\{hyperref\}/);
      // hyperref is loaded last (standard practice)
      const afterHyperref = preamble.split("\\usepackage{hyperref}")[1] ?? "";
      expect(afterHyperref).not.toMatch(/\\usepackage\{/);
    });
  }
});
