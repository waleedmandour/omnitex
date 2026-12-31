/** Small helpers to build IR objects directly for unit tests. */

import type { ParagraphBlock, Run } from "../../src/core/model/ir.js";

export interface ParaOptions {
  text: string;
  styleId?: string;
  bold?: boolean;
  outlineLevel?: number | null;
  numId?: number | null;
  paraIndex?: number;
}

export function makePara(opts: ParaOptions): ParagraphBlock {
  const runs: Run[] = [
    { kind: "text", text: opts.text, bold: opts.bold ?? false, italic: false, mono: false },
  ];
  return {
    kind: "para",
    paraIndex: opts.paraIndex ?? 0,
    runs,
    styleId: opts.styleId ?? null,
    outlineLevel: opts.outlineLevel ?? null,
    numId: opts.numId ?? null,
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
