/**
 * Phase 1 item 5: vertical merges must not drop cells, and span counting
 * must respect the merge's column.
 */

import { describe, it, expect } from "vitest";
import { renderTable } from "../../src/core/tables/tables.js";
import type { ParagraphBlock, TableBlock, TableCell } from "../../src/core/model/ir.js";

function makeCellPara(text: string): ParagraphBlock {
  return {
    kind: "para",
    paraIndex: 0,
    runs: [{ kind: "text", text, bold: false, italic: false, mono: false }],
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
const cell = (text: string, vMerge: TableCell["vMerge"] = null, gridSpan = 1): TableCell => ({
  paragraphs: [makeCellPara(text)],
  gridSpan,
  vMerge,
  widthTwips: null,
});
const table = (rows: Array<{ header?: boolean; cells: TableCell[] }>, grid = [3000, 3000, 3000]): TableBlock => ({
  kind: "table",
  tableIndex: 1,
  grid,
  rows: rows.map((r) => ({ header: r.header ?? false, cells: r.cells })),
  styleId: null,
  captionText: null,
});

describe("vertical merges keep every cell (Phase 1 item 5)", () => {
  it("a 3-row merge in column 0 keeps all other columns' cells", () => {
    const r = renderTable(
      table([
        { cells: [cell("A", "restart"), cell("B"), cell("C")] },
        { cells: [cell("", "continue"), cell("D"), cell("E")] },
        { cells: [cell("", "continue"), cell("F"), cell("G")] },
      ]),
    );
    for (const t of ["B", "C", "D", "E", "F", "G"]) {
      expect(r.latex).toContain(t);
    }
    expect(r.latex).toContain("\\multirow{3}{*}{A}");
    // rows 2/3 must not repeat a multirow placeholder cell
    expect(r.latex.match(/multirow/g)?.length).toBe(1);
  });

  it("span counting respects the column: two restarts side by side", () => {
    // A restarts in col 0 spanning 2 rows; X restarts in col 1 but is NOT
    // continued in row 2 (its neighbour D has no vMerge). The old scan found
    // "the first continue cell in the row" regardless of column, inflating
    // X's span and shifting/dropping D.
    const r = renderTable(
      table([
        { cells: [cell("A", "restart"), cell("X", "restart"), cell("Z")] },
        { cells: [cell("", "continue"), cell("D"), cell("E")] },
      ]),
    );
    expect(r.latex).toContain("\\multirow{2}{*}{A}");
    expect(r.latex).not.toMatch(/\\multirow\{\d+\}\{\*\}\{X\}/);
    expect(r.latex).toContain("X");
    expect(r.latex).toContain("D");
    expect(r.latex).toContain("E");
    expect(r.latex).toContain("Z");
  });

  it("merged columns with gridSpan keep the row geometry", () => {
    const r = renderTable(
      table(
        [
          { cells: [cell("A", "restart", 1), cell("B")] },
          { cells: [cell("", "continue", 1), cell("C")] },
        ],
        [3000, 3000],
      ),
    );
    expect(r.latex).toContain("\\multirow{2}{*}{A}");
    expect(r.latex).toContain("B");
    expect(r.latex).toContain("C");
  });
});
