/**
 * Phase 5 item 31: the plain-pdflatex fallback used to run ONE pass without
 * bibtex — references printed empty. The engine now runs the full
 * pass → bibtex → pass ×2 cycle whenever the entry uses \bibliography.
 */

import { describe, it, expect } from "vitest";
import { needsBibtexCycle, pdflatexSequence } from "../../src/export/compile-check.js";

describe("pdflatex bibtex cycle (Phase 5 item 31)", () => {
  it("detects \\bibliography entries", () => {
    expect(needsBibtexCycle("\\bibliography{refs}")).toBe(true);
    expect(needsBibtexCycle("plain text only")).toBe(false);
  });

  it("emits pass → bibtex → pass ×2 for bibliography entries", () => {
    const seq = pdflatexSequence("\\bibliographystyle{plainnat}\n\\bibliography{refs}\n", "main.tex");
    expect(seq.map((s) => s.cmd)).toEqual(["pdflatex", "bibtex", "pdflatex", "pdflatex"]);
    expect(seq[1]!.args).toEqual(["main.aux"]);
  });

  it("single pass for entries without a bibliography", () => {
    const seq = pdflatexSequence("no refs here", "main.tex");
    expect(seq.length).toBe(1);
    expect(seq[0]!.cmd).toBe("pdflatex");
  });
});
