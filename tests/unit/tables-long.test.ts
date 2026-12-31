/**
 * Phase 1 item 6: xltabular must not sit inside a table float (a long table
 * is cut off); a marked header row alone must not make a table long; column
 * widths must account for \tabcolsep; two-column targets get table* floats.
 */

import { describe, it, expect } from "vitest";
import { OoxmlPackage } from "../../src/core/ooxml/package.js";
import { Ledger } from "../../src/core/model/ir.js";
import { parseDocument } from "../../src/core/parser.js";
import { assembleManuscript } from "../../src/core/pipeline.js";
import { getTarget } from "../../src/core/targets/targets.js";
import type { TargetManifest } from "../../src/core/targets/targets.js";
import { renderManuscript } from "../../src/core/render/renderer.js";
import { buildDocx } from "../helpers/docx-builder.js";

function pipeline(docx: Uint8Array, target?: TargetManifest) {
  const pkg = OoxmlPackage.open(docx);
  const ledger = new Ledger();
  const parsed = parseDocument(pkg, ledger);
  const { manuscript } = assembleManuscript(pkg, ledger, parsed);
  const t = target ?? getTarget("generic-article")!;
  const render = renderManuscript(manuscript, t, {
    ledger,
    bookmarks: parsed.bookmarks,
    figureExt: () => "png",
    refLabel: () => null,
  });
  return { manuscript, render };
}

const manyRows = (n: number) => ({
  grid: [3000, 3000],
  rows: [
    { header: true, cells: [{ text: "Id" }, { text: "Value" }] },
    ...Array.from({ length: n }, (_, i) => ({ cells: [{ text: `r${i}` }, { text: String(i) }] })),
  ],
});

describe("long tables (Phase 1 item 6)", () => {
  it("a 70-row table renders xltabular OUTSIDE the table float with the caption inside", () => {
    const docx = buildDocx({
      paras: [
        { text: "Study", style: "Title" },
        { text: "Table 1: Long measurement series.", style: "Caption" },
      ],
      tables: [manyRows(70)],
    });
    const { render } = pipeline(docx);
    const tex = render.mainTex;
    // the xltabular block must not be wrapped in a floating table
    expect(tex).not.toMatch(/\\begin\{table\}[\s\S]*\\begin\{xltabular\}/);
    expect(tex).toContain("\\begin{xltabular}");
    // the caption lives inside the xltabular (longtable) as its head row
    expect(tex).toMatch(/\\begin\{xltabular\}[^\n]*\}\s*\n\s*\\caption\{[^}]*\}\\label\{tab:[^}]+\}\\\\/);
    expect(tex).toContain("\\bottomrule");
    expect(tex).toContain("\\end{xltabular}");
  });

  it("a header row alone does NOT make a two-row table long", () => {
    const docx = buildDocx({
      paras: [{ text: "Study", style: "Title" }],
      tables: [
        {
          grid: [3000, 3000],
          rows: [
            { header: true, cells: [{ text: "Model" }, { text: "Accuracy" }] },
            { cells: [{ text: "CNN" }, { text: "92%" }] },
          ],
        },
      ],
    });
    const { render } = pipeline(docx);
    expect(render.mainTex).toContain("\\begin{tabular}");
    expect(render.mainTex).not.toContain("\\begin{xltabular}");
  });

  it("p-column widths account for \\tabcolsep so the table fits \\textwidth", () => {
    const docx = buildDocx({
      paras: [{ text: "Study", style: "Title" }],
      tables: [manyRows(2)],
    });
    const { render } = pipeline(docx);
    expect(render.mainTex).toMatch(/p\{\\dimexpr 0\.5\\textwidth-2\\tabcolsep\\relax\}/);
  });

  it("two-column targets emit table* floats (full-width float)", () => {
    const docx = buildDocx({
      paras: [{ text: "Study", style: "Title" }],
      tables: [manyRows(2)],
    });
    const generic = getTarget("generic-article")!;
    const twoCol: TargetManifest = { ...generic, id: "acmart", twoColumn: true };
    const { render } = pipeline(docx, twoCol);
    expect(render.mainTex).toContain("\\begin{table*}[htbp]");
    expect(render.mainTex).toContain("\\end{table*}");
    expect(render.mainTex).not.toMatch(/\\begin\{table\}\[htbp\]/);
  });
});
