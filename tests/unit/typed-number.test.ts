/**
 * Phase 1 item 4: stripTypedNumber must not delete author initials.
 * "A. Smith argued …" keeps its initial; real typed numbering (1., 2.3,
 * multi-char Roman, "B)" markers) is still stripped.
 */

import { describe, it, expect } from "vitest";
import { OoxmlPackage } from "../../src/core/ooxml/package.js";
import { Ledger } from "../../src/core/model/ir.js";
import { parseDocument } from "../../src/core/parser.js";
import { assembleManuscript } from "../../src/core/pipeline.js";
import { getTarget } from "../../src/core/targets/targets.js";
import { renderManuscript } from "../../src/core/render/renderer.js";
import { buildDocx } from "../helpers/docx-builder.js";

function render(paras: Array<{ text: string }>) {
  const docx = buildDocx({
    paras: [
      { text: "Study", style: "Title" },
      { text: "Introduction", style: "Heading1" },
      ...paras,
    ],
  });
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
  return render.mainTex;
}

describe("stripTypedNumber keeps initials (Phase 1 item 4)", () => {
  it("keeps a leading initial in prose: A. Smith", () => {
    const tex = render([{ text: "A. Smith argued in 2020 that galaxies cluster." }]);
    expect(tex).toContain("A. Smith argued");
    expect(tex).not.toContain("galaxies cluster. Smith argued");
  });

  it("keeps Roman-letter initials: D. Smith, I. Jones, M. Lee", () => {
    const tex = render([
      { text: "D. Smith and I. Jones and M. Lee reviewed the data." },
      { text: "L. Petit confirmed it." },
      { text: "C. Wong compiled the results." },
    ]);
    expect(tex).toContain("D. Smith and I. Jones");
    expect(tex).toContain("M. Lee");
    expect(tex).toContain("L. Petit");
    expect(tex).toContain("C. Wong");
  });

  it("still strips decimal typed numbering in prose", () => {
    const tex = render([{ text: "1. Prepare the samples." }, { text: "2.3 Measure the output." }]);
    expect(tex).toContain("Prepare the samples.");
    expect(tex).toContain("Measure the output.");
    expect(tex).not.toContain("1. Prepare");
  });

  it("still strips multi-character Roman numbering", () => {
    const tex = render([{ text: "IV. Collect the data." }]);
    expect(tex).toContain("Collect the data.");
    expect(tex).not.toContain("IV. Collect");
  });
});
