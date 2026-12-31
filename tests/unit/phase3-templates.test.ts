/**
 * Phase 3: target manifests and front-matter emission verified against the
 * current official samples (research-verified 2026-12-31):
 *   - acmart 2.22: [manuscript,screen,review]; per-author affiliation with
 *     institution+city+country (country is a hard error when missing); all
 *     linked affiliations kept; CCS concepts flagged for the author;
 *   - elsarticle 3.5: verified;
 *   - SoftwareX: elsarticle NUMBERED style (elsarticle-num), not author-year;
 *   - sn-jnl (template v3): the class sets \bibliographystyle itself — never
 *     emit it; \affil with \orgname/\orgaddress{nested macros}; only the
 *     corresponding author is starred;
 *   - interact: keywords in a keywords ENVIRONMENT (no \PACS), natbib loaded
 *     explicitly with the sample's \bibpunct, bst apacite.
 */

import { describe, it, expect } from "vitest";
import { Ledger } from "../../src/core/model/ir.js";
import type { Manuscript } from "../../src/core/model/ir.js";
import { getTarget } from "../../src/core/targets/targets.js";
import { renderManuscript } from "../../src/core/render/renderer.js";

function ms(): Manuscript {
  return {
    frontMatter: {
      title: "Two authors",
      subtitle: null,
      authors: [
        {
          given: "Alice", particle: null, family: "Rendered", suffix: null,
          literal: "Alice Rendered", email: "alice@cairo.edu.eg", orcid: null,
          corresponding: true, equalContribution: false, confidence: 0.9, origin: "rule",
        },
        {
          given: "Bob", particle: null, family: "Chen", suffix: null,
          literal: "Bob Chen", email: "bob@giza.edu.eg", orcid: null,
          corresponding: false, equalContribution: false, confidence: 0.9, origin: "rule",
        },
      ],
      affiliations: [
        {
          organization: "University of Cairo", addressline: null, city: "Cairo",
          postcode: "12345", state: null, country: "Egypt", countryIso: null,
          literal: "University of Cairo, Cairo, Egypt", confidence: 0.9, origin: "rule",
        },
        {
          organization: "University of Giza", addressline: null, city: "Giza",
          postcode: null, state: null, country: "Egypt", countryIso: null,
          literal: "University of Giza, Giza, Egypt", confidence: 0.9, origin: "rule",
        },
      ],
      authorAffiliations: [[0], [1]],
      abstract: "Abstract text.",
      keywords: ["galaxies", "classification"],
      articleType: null, runningTitle: null, extraSections: [],
      confidence: 0.9, origin: "rule",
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
        family: "zotero", renderedText: "(Rendered 2020)", itemIds: ["text:r|2020|s"],
        prefix: null, locator: null, label: null, suffix: null,
        authorOnly: false, suppressAuthor: false, edited: false, paraIndex: 0, offset: 0,
      },
    ],
    items: [
      {
        id: "text:r|2020|s", key: "rendered2020s", family: "zotero", entryType: "article",
        fields: {
          type: "article-journal", doi: null, pmid: null, arxiv: null, isbn: null,
          title: "S", authors: [], year: "2020", container: "J", volume: null,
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

function render(targetId: string): string {
  return renderManuscript(ms(), getTarget(targetId)!, {
    ledger: new Ledger(),
    bookmarks: new Map(),
    figureExt: () => "png",
    refLabel: () => null,
  }).mainTex;
}

describe("acmart (Phase 3 item 15)", () => {
  const tex = render("acmart");
  it("uses the official submission options", () => {
    expect(getTarget("acmart")!.documentclass).toBe("\\documentclass[manuscript,screen,review]{acmart}");
  });
  it("keeps every linked affiliation per author with institution/city/country", () => {
    expect(tex).toContain("\\institution{University of Cairo}");
    expect(tex).toContain("\\institution{University of Giza}");
    expect(tex).toContain("\\city{Cairo}");
    expect(tex).toContain("\\country{Egypt}");
  });
  it("flags CCS concepts for the author", () => {
    expect(getTarget("acmart")!.authorNotes?.some((n) => /CCS/i.test(n))).toBe(true);
  });
  it("records the verified template version", () => {
    expect(getTarget("acmart")!.verifiedVersion).toContain("2.22");
  });
});

describe("SoftwareX (Phase 3 item 17)", () => {
  it("uses the official numbered template, not author-year", () => {
    const t = getTarget("softwarex")!;
    expect(t.documentclass).toBe("\\documentclass[preprint,12pt,a4paper]{elsarticle}");
    expect(t.bibliography).toBe("natbib-numeric");
    expect(t.bstFile).toBe("elsarticle-num");
    expect(t.authorNotes?.some((n) => /4,?000 words/i.test(n))).toBe(true);
  });
});

describe("sn-jnl (Phase 3 item 18)", () => {
  const tex = render("sn-jnl");
  it("never emits \\bibliographystyle — the class sets it itself", () => {
    expect(tex).not.toContain("\\bibliographystyle");
    expect(getTarget("sn-jnl")!.classSetsBibliographystyle).toBe(true);
  });
  it("uses \\fnm/\\sur, \\email, and \\affil with \\orgname/\\orgaddress nested macros", () => {
    expect(tex).toContain("\\author*[1]{\\fnm{Alice}\\sur{Rendered}}");
    expect(tex).toContain("\\email{alice@cairo.edu.eg}");
    expect(tex).toContain("\\orgname{University of Cairo}");
    expect(tex).toContain("\\orgaddress{\\city{Cairo}");
    expect(tex).not.toMatch(/orgaddress\{city=/);
  });
  it("stars only the corresponding author", () => {
    expect(tex).toContain("\\author*[1]{");
    expect(tex).not.toContain("\\author*[2]{");
  });
});

describe("interact (Phase 3 item 19)", () => {
  const tex = render("interact");
  it("emits keywords in the keywords environment, never \\PACS", () => {
    expect(tex).toContain("\\begin{keywords}");
    expect(tex).toContain("galaxies; classification");
    expect(tex).not.toContain("\\PACS");
  });
  it("loads natbib explicitly (the class does not) with the sample's \\bibpunct", () => {
    expect(tex).toContain("\\usepackage[longnamesfirst,sort]{natbib}");
    expect(tex).toContain("\\bibpunct");
  });
  it("uses the apacite reference style from the current official template", () => {
    expect(getTarget("interact")!.bstFile).toBe("apacite");
  });
});

describe("elsarticle (Phase 3 item 16)", () => {
  it("records the verified 3.5 template version", () => {
    expect(getTarget("elsarticle")!.verifiedVersion).toContain("3.5");
  });
});
