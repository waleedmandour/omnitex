/** Shared helpers for reading text out of parsed IR blocks. */

import type { Run } from "../model/ir.js";

/** Plain text of a run list; math becomes "$…$" marker text, citations keep rendered text. */
export function textOfRuns(runs: Run[], opts: { citationText?: Map<number, string> } = {}): string {
  let out = "";
  for (const r of runs) {
    switch (r.kind) {
      case "text":
        out += r.text;
        break;
      case "math":
        out += "$";
        break;
      case "citation": {
        const t = opts.citationText?.get(r.occurrenceIndex) ?? "$CITATION$";
        out += t;
        break;
      }
      case "link":
        out += r.text;
        break;
      case "footnote-ref":
        out += "[^]";
        break;
      case "image":
        out += "[FIGURE]";
        break;
      case "cross-ref":
        out += r.rendered;
        break;
    }
  }
  return out;
}
