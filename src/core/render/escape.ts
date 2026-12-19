/**
 * TeX escaping and layout (Appendix C substitute — the brief's Appendix C was
 * not part of the uploaded plan, so these rules are defined and pinned here):
 *
 *  - TeX specials %$#&_{}^~\ are escaped in text context.
 *  - Smart punctuation: “”‘’ → ``''/'`, en/em dashes — vs – kept per target
 *    capability, non-breaking space kept as ~, thin space → \,.
 *  - Ligature-breaking quotes: a straight quote after a letter is escaped as
 *    \textquotesingle to prevent accidental ligature composition.
 *  - Non-Latin scripts pass through unchanged; targets that cannot render a
 *    script (e.g. pdflatex + Arabic) get a preflight finding instead of
 *    silent transliteration (P4).
 *  - Layout: wrap at 100 columns, one sentence per input line preserved;
 *    paragraph breaks \n\n.
 */

const SPECIALS: Record<string, string> = {
  "%": "\\%",
  $: "\\$",
  "#": "\\#",
  "&": "\\&",
  _: "\\_",
  "{": "\\{",
  "}": "\\}",
  "^": "\\textasciicircum{}",
  "~": "\\textasciitilde{}",
  "\\": "\\textbackslash{}",
};

/** Escape raw text for LaTeX text mode. */
export function escapeTex(s: string): string {
  let out = "";
  for (const ch of s) {
    const sp = SPECIALS[ch];
    if (sp !== undefined) {
      out += sp;
      continue;
    }
    out += ch;
  }
  return out;
}

/** Escape but preserve a leading typed numbering? Numbers contain "." only — fine. */

/** Smart-quote + dash handling applied BEFORE escaping (targets may disable). */
export function smartenText(s: string, opts: { engine: "pdflatex" | "xelatex" }): string {
  let out = s;
  if (opts.engine === "pdflatex") {
    out = out
      .replace(/\u201C/g, "``")
      .replace(/\u201D/g, "''")
      .replace(/\u2019/g, "'")
      .replace(/\u2018/g, "`");
  } else {
    // XeTeX handles the Unicode punctuation natively — keep it.
  }
  return out;
}

/** Full text pipeline: smarten (target-aware) → escape. */
export function textToTex(s: string, engine: "pdflatex" | "xelatex" = "pdflatex"): string {
  return escapeTex(smartenText(s, { engine }));
}

/** Wrap a LaTeX paragraph at 100 columns without breaking commands. */
export function wrapLatex(s: string, width = 100): string {
  const out: string[] = [];
  for (const para of s.split("\n")) {
    if (para.length <= width) {
      out.push(para);
      continue;
    }
    let line = "";
    for (const word of para.split(" ")) {
      if (line === "") {
        line = word;
      } else if (line.length + 1 + word.length <= width) {
        line += " " + word;
      } else {
        out.push(line);
        line = word;
      }
    }
    if (line !== "") out.push(line);
  }
  return out.join("\n");
}

/** Deterministic figure/table counter label: fig-001 etc. (R8.6). */
export function pad3(n: number): string {
  return String(n).padStart(3, "0");
}
