/**
 * Phase 3 item 16 (elsarticle): each \ead must follow its own \author (a
 * trailing \ead block binds to the wrong author), corresponding authors get
 * \corref/\cortext, and class version metadata is recorded.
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
          postcode: null, state: null, country: "Egypt", countryIso: null,
          literal: "University of Cairo, Cairo, Egypt", confidence: 0.9, origin: "rule",
        },
      ],
      authorAffiliations: [[0], [0]],
      abstract: "Abstract text.",
      keywords: ["galaxies"],
      articleType: null, runningTitle: null, extraSections: [],
      confidence: 0.9, origin: "rule",
    },
    body: [], footnotes: [], endnotes: [], occurrences: [], items: [], figures: [],
    journalAdministrativeDropped: [], keptBibliographyText: null,
  };
}

function renderElsarticle(): string {
  return renderManuscript(ms(), getTarget("elsarticle")!, {
    ledger: new Ledger(),
    bookmarks: new Map(),
    figureExt: () => "png",
    refLabel: () => null,
  }).mainTex;
}

describe("elsarticle front matter (Phase 3 item 16)", () => {
  const tex = renderElsarticle();
  const lines = tex.split("\n");

  it("each \\ead directly follows its own \\author", () => {
    const eadAlice = lines.findIndex((l) => l.includes("\\ead{alice@cairo.edu.eg}"));
    const authorAlice = lines.findIndex((l) => l.includes("\\author[1]{Alice Rendered}"));
    const eadBob = lines.findIndex((l) => l.includes("\\ead{bob@giza.edu.eg}"));
    const authorBob = lines.findIndex((l) => l.includes("\\author[1]{Bob Chen}"));
    expect(authorAlice).toBeGreaterThanOrEqual(0);
    expect(authorBob).toBeGreaterThan(authorAlice);
    expect(eadAlice).toBeGreaterThan(authorAlice);
    expect(eadAlice).toBeLessThan(authorBob);
    expect(eadBob).toBeGreaterThan(authorBob);
    // no trailing block of \ead lines after the affiliations
    const lastAff = lines.findIndex((l) => l.includes("\\affiliation[1]{"));
    expect(eadBob).toBeLessThan(lastAff === -1 ? Number.MAX_SAFE_INTEGER : lastAff);
  });

  it("the corresponding author gets \\corref and \\cortext", () => {
    expect(tex).toContain("\\corref{cor1}");
    expect(tex).toContain("\\cortext[cor1]{Corresponding author}");
    // only the corresponding author carries it
    const correfCount = (tex.match(/\\corref\{/g) ?? []).length;
    expect(correfCount).toBe(1);
  });
});
