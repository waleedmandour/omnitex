/**
 * Table conversion (R8.7): Word grid model → LaTeX. Column widths become
 * p{…} fractions of \textwidth; horizontal merges become \multicolumn,
 * vertical merges \multirow (fixed at 1 when unresolvable); booktabs default
 * (v0 rules), longtable via xltabular when row count exceeds 20 or a header
 * row is marked to repeat. Nested tables flatten with a ledger row. Footnotes
 * inside cells become \footnotemark/\footnotetext.
 */

import type { ParagraphBlock, Run, TableBlock, TableCell, TableRowBlock } from "../model/ir.js";

export interface TableRenderOptions {
  /** Maximum cells before a long table is forced. */
  longTableRowsThreshold: number;
  /** \textwidth fractions for p-columns, 3 decimals (R8.7.4). */
  textWidthEmu: number;
  /** Set false for two-column layouts (acmart sigconf, …): longtable cannot
   *  span columns ("longtable not in 1-column mode"), so xltabular is
   *  suppressed and a plain tabular is emitted instead. */
  allowLongtable?: boolean;
}

export interface TableRenderResult {
  latex: string;
  usedPackages: string[];
  warnings: string[];
  isLong: boolean;
}

const DEFAULT_OPTS: TableRenderOptions = {
  longTableRowsThreshold: 20,
  textWidthEmu: 5486400, // 6 in — relative fractions only (R8.7.4)
};

/** Callback that renders a cell's paragraphs to LaTeX (keeps table logic pure). */
export type CellRenderer = (paras: ParagraphBlock[]) => string;

export function renderTable(
  table: TableBlock,
  opts: TableRenderOptions = DEFAULT_OPTS,
  renderCellParas: CellRenderer = (paras) =>
    paras
      .map((p) => p.runs.map((r) => (r.kind === "text" ? r.text : "")).join(""))
      .join(" ")
      .trim(),
): TableRenderResult {
  const warnings: string[] = [];
  const usedPackages: string[] = ["booktabs"];
  const nCols = countColumns(table);

  // resolve vertical merges across rows
  const grid = buildGrid(table, nCols, renderCellParas, warnings);

  // Phase 1 item 6: a marked header row alone does NOT make a table long —
  // only row count past the threshold does. (Header repetition across pages
  // only matters when the table actually spans pages.)
  const isLong = opts.allowLongtable !== false && table.rows.length > opts.longTableRowsThreshold;

  const colSpec = columnSpec(table, nCols, opts);

  const lines: string[] = [];
  if (isLong) {
    usedPackages.push("xltabular");
    lines.push(`\\begin{xltabular}{\\textwidth}{${colSpec}}`);
  } else {
    lines.push(`\\begin{tabular}{${colSpec}}`);
  }
  lines.push("\\toprule");

  let headerEmitted = false;
  for (const row of grid) {
    const cells = row
      .filter((c) => c !== null && !c.skipped)
      .map((c) => renderCell(c!, warnings, usedPackages));
    if (cells.length === 0) continue;
    lines.push(cells.join(" & ") + " \\\\");
    if (!headerEmitted && row.some((c) => c !== null && c.header)) {
      lines.push("\\midrule");
      headerEmitted = true;
    }
  }
  lines.push("\\bottomrule");
  lines.push(isLong ? "\\end{xltabular}" : "\\end{tabular}");
  return { latex: lines.join("\n"), usedPackages, warnings, isLong };
}

interface GridCell {
  text: string;
  colSpan: number;
  rowSpan: number;
  header: boolean;
  repeatHeader: boolean;
  skipped: boolean;
  /** \multicolumn{c}{|c|}-style column spec override for this cell. */
  alignment: "l" | "c" | "r";
}

function countColumns(table: TableBlock): number {
  let maxCols = 0;
  for (const row of table.rows) {
    let cols = 0;
    for (const cell of row.cells) cols += cell.gridSpan;
    maxCols = Math.max(maxCols, cols);
  }
  return Math.max(maxCols, table.grid.length, 1);
}

function buildGrid(table: TableBlock, nCols: number, renderCellParas: CellRenderer, warnings: string[]): Array<Array<GridCell | null>> {
  const grid: Array<Array<GridCell | null>> = [];
  // Active vertical spans: start column → remaining continuation rows.
  // Phase 1 item 5: spans are tracked per column and continuation cells are
  // matched by their true column index (walked via gridSpan), never by
  // "first continue cell in the row".
  const openSpans = new Map<number, { cell: GridCell; remaining: number }>();

  /** The cell of `row` that occupies grid column `col` (via gridSpan walk). */
  const cellAtColumn = (row: TableRowBlock, col: number): TableCell | null => {
    let c = 0;
    for (const cell of row.cells) {
      if (col >= c && col < c + cell.gridSpan) return cell;
      c += cell.gridSpan;
    }
    return null;
  };

  for (let r = 0; r < table.rows.length; r++) {
    const srcRow = table.rows[r]!;
    const row: Array<GridCell | null> = new Array(nCols).fill(null);
    let col = 0;
    for (const cell of srcRow.cells) {
      const cellCol = col;
      col += cell.gridSpan;
      if (cellCol >= nCols) {
        warnings.push(`table row ${r + 1} has more cells than the grid (${nCols} columns) — extra cells dropped`);
        break;
      }
      if (cell.vMerge === "continue") {
        const span = openSpans.get(cellCol);
        if (span) {
          // continuation of a restart above: placeholder cell marked skipped
          row[cellCol] = { ...span.cell, colSpan: cell.gridSpan, skipped: true };
          span.remaining--;
          if (span.remaining <= 0) openSpans.delete(cellCol);
        } else {
          // continue cell without a restart above (row deleted in Word):
          // keep the slot as an empty cell so the geometry stays aligned
          row[cellCol] = {
            text: "",
            colSpan: cell.gridSpan,
            rowSpan: 1,
            header: srcRow.header,
            repeatHeader: srcRow.header,
            skipped: false,
            alignment: "l",
          };
        }
        continue;
      }
      const text = renderCellParas(cell.paragraphs).trim();
      const gc: GridCell = {
        text,
        colSpan: cell.gridSpan,
        rowSpan: 1,
        header: srcRow.header,
        repeatHeader: srcRow.header,
        skipped: false,
        alignment: "l",
      };
      row[cellCol] = gc;
      if (cell.vMerge === "restart") {
        // count following rows whose cell at THIS column continues the merge
        let span = 1;
        for (let rr = r + 1; rr < table.rows.length; rr++) {
          const nextCell = cellAtColumn(table.rows[rr]!, cellCol);
          if (!nextCell || nextCell.vMerge !== "continue") break;
          span++;
        }
        if (span > 1) {
          gc.rowSpan = span;
          openSpans.set(cellCol, { cell: gc, remaining: span - 1 });
        }
      }
    }
    grid.push(row);
  }
  return grid;
}

/** This is a structural preview; the renderer substitutes real LaTeX per run. */
export interface ColumnSpecResult {
  spec: string;
}

function columnSpec(table: TableBlock, nCols: number, opts: TableRenderOptions): string {
  // Sum explicit widths per grid column; unknown columns get "l".
  const widths = new Array<number>(nCols).fill(0);
  let anyWidth = false;
  for (let i = 0; i < nCols; i++) {
    widths[i] = table.grid[i] ?? 0;
    if (widths[i]! > 0) anyWidth = true;
  }
  if (!anyWidth) return "l".repeat(nCols);
  const total = widths.reduce((a, b) => a + b, 0);
  // Phase 1 item 6: each p-column shrinks by 2\tabcolsep — the tabular adds
  // that padding around every column, so plain p{frac\textwidth} fractions
  // overflow \textwidth by 2·nCols·\tabcolsep (an Overfull \hbox on every
  // page; worse inside two-column layouts).
  const spec = widths
    .map((w) => {
      if (w <= 0) return "l";
      const frac = Math.round((w / total) * 1000) / 1000;
      return `p{\\dimexpr ${frac}\\textwidth-2\\tabcolsep\\relax}`;
    })
    .join("");
  void opts;
  return spec;
}

function renderCell(cell: GridCell, warnings: string[], usedPackages: string[]): string {
  const text = cell.text === "" ? "" : cell.text;
  if (cell.rowSpan > 1) {
    usedPackages.push("multirow");
    if (cell.colSpan > 1) {
      warnings.push("cell has both a row and a column span — rendered as multicolumn only");
      return `\\multicolumn{${cell.colSpan}}{l}{${text}}`;
    }
    return `\\multirow{${cell.rowSpan}}{*}{${text}}`;
  }
  if (cell.colSpan > 1) {
    return `\\multicolumn{${cell.colSpan}}{l}{${text}}`;
  }
  return text;
}

/** Helper for the renderer: paragraphs of a cell rendered as one line. */
export function flattenCellParagraphs(paras: ParagraphBlock[], renderRun: (r: Run) => string): string {
  const parts: string[] = [];
  for (const p of paras) {
    for (const run of p.runs) parts.push(renderRun(run));
  }
  return parts.join(" ").trim();
}
