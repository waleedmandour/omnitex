/**
 * Phase 2 item 14: a citation prefix alone must not be printed as a suffix.
 * natbib reads ONE optional argument as the postnote — "\citep[see]{key}"
 * renders "(Smith 2020, see)". The prefix belongs in the first bracket:
 * "\citep[see][]{key}".
 */

import { describe, it, expect } from "vitest";
import { Ledger } from "../../src/core/model/ir.js";
import type { Manuscript } from "../../src/core/model/ir.js";
import { getTarget } from "../../src/core/targets/targets.js";
import { renderManuscript } from "../../src/core/render/renderer.js";

function msWith(prefix: string | null, suffix: string | null): Manuscript {
  return {
    frontMatter: {
      title: "T", subtitle: null, authors: [], affiliations: [], authorAffiliations: [],
      abstract: null, keywords: [], articleType: null, runningTitle: null,
      extraSections: [], confidence: 0.9, origin: "rule",
    },
    body: [
      {
        kind: "para",
        paraIndex: 0,
        runs: [{ kind: "citation", occurrenceIndex: 0 }],
        styleId: null, outlineLevel: null, numId: null, ilvl: null, listOrdered: null,
        alignment: null, bidi: false, lang: null, typedNumber: null, caption: null,
        bookmarkName: null, maxFontHalfPoints: null,
      },
    ],
    footnotes: [],
    endnotes: [],
    occurrences: [
      {
        family: "zotero",
        renderedText: "(see Smith 2020)",
        itemIds: ["text:smith|2020|study"],
        prefix, locator: null, label: null, suffix,
        authorOnly: false, suppressAuthor: false, edited: false,
        paraIndex: 0, offset: 0,
      },
    ],
    items: [
      {
        id: "text:smith|2020|study", key: "smith2020study", family: "zotero", entryType: "article",
        fields: {
          type: "article-journal", doi: null, pmid: null, arxiv: null, isbn: null,
          title: "Study", authors: [], year: "2020", container: null, volume: null,
          issue: null, pages: null, publisher: null, address: null, edition: null,
          url: null, urldate: null, language: null, howpublished: null, note: null,
        },
        confidence: 0.9, origin: "rule", editedCitation: false, mergeNotes: [], uncited: false,
      },
    ],
    figures: [],
    journalAdministrativeDropped: [],
    keptBibliographyText: null,
  };
}

function render(ms: Manuscript): string {
  return renderManuscript(ms, getTarget("generic-article")!, {
    ledger: new Ledger(),
    bookmarks: new Map(),
    figureExt: () => "png",
    refLabel: () => null,
  }).mainTex;
}

describe("citation prefix/suffix brackets (Phase 2 item 14)", () => {
  it("prefix alone goes to the first bracket: \\citep[see][]{key}", () => {
    const tex = render(msWith("see", null));
    expect(tex).toContain("\\citep[see][]{smith2020study}");
    expect(tex).not.toContain("\\citep[see]{smith2020study}");
  });

  it("suffix alone keeps the single postnote bracket", () => {
    const tex = render(msWith(null, "p. 5"));
    expect(tex).toContain("\\citep[p. 5]{smith2020study}");
  });

  it("prefix and suffix fill both brackets", () => {
    const tex = render(msWith("see", "p. 5"));
    expect(tex).toContain("\\citep[see][p. 5]{smith2020study}");
  });
});
