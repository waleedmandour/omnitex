/**
 * Unicode math tables for OMML→LaTeX (R8.5.1).
 * Mathematical Alphanumeric Symbols (U+1D400–U+1D7FF) map to LaTeX font
 * commands; operators, arrows and Greek letters map to their LaTeX macros.
 * Word inserts invisible function-apply characters (U+2061–U+2064) which are
 * stripped. Output is plain LaTeX — no \unicode or raw codepoints.
 */

export interface MathAlphaStyle {
  cmd: string | null; // null → italic default (no command), "mathrm" for upright
}

interface Block {
  start: number;
  end: number;
  /** "italic" | "bold" | "bold-italic" | "script" | "bold-script" | "fraktur" | "double-struck" | "sans" | "sans-bold" | "sans-italic" | "sans-bold-italic" | "mono" | "upright" */
  style: string;
  offset: number; // 'A' base or 'a' base or digit base
}

const BLOCKS: Block[] = [
  { start: 0x1d400, end: 0x1d433, style: "bold", offset: 0x41 }, // A-Z a-z (contiguous)
  { start: 0x1d434, end: 0x1d467, style: "italic", offset: 0x41 },
  { start: 0x1d468, end: 0x1d49b, style: "bold-italic", offset: 0x41 },
  { start: 0x1d49c, end: 0x1d4cf, style: "script", offset: 0x41 },
  { start: 0x1d4d0, end: 0x1d503, style: "bold-script", offset: 0x41 },
  { start: 0x1d504, end: 0x1d537, style: "fraktur", offset: 0x41 },
  { start: 0x1d538, end: 0x1d56b, style: "double-struck", offset: 0x41 },
  { start: 0x1d56c, end: 0x1d59f, style: "bold", offset: 0x41 },
  { start: 0x1d5a0, end: 0x1d5d3, style: "sans", offset: 0x41 },
  { start: 0x1d5d4, end: 0x1d607, style: "sans-bold", offset: 0x41 },
  { start: 0x1d608, end: 0x1d63b, style: "sans-italic", offset: 0x41 },
  { start: 0x1d63c, end: 0x1d66f, style: "sans-bold-italic", offset: 0x41 },
  { start: 0x1d670, end: 0x1d6a3, style: "mono", offset: 0x41 },
  { start: 0x1d6a8, end: 0x1d6e1, style: "bold-greek", offset: 0x391 }, // Α-ω (two sub-ranges but contiguous mapping)
  { start: 0x1d6e2, end: 0x1d71b, style: "italic-greek", offset: 0x391 },
  { start: 0x1d71c, end: 0x1d755, style: "bold-italic-greek", offset: 0x391 },
  { start: 0x1d756, end: 0x1d78d, style: "sans-greek", offset: 0x391 },
  { start: 0x1d790, end: 0x1d7c9, style: "sans-bold-greek", offset: 0x391 },
  { start: 0x1d7ce, end: 0x1d7d7, style: "bold", offset: 0x30 }, // digits
  { start: 0x1d7d8, end: 0x1d7e1, style: "double-struck", offset: 0x30 },
  { start: 0x1d7e2, end: 0x1d7eb, style: "sans", offset: 0x30 },
  { start: 0x1d7ec, end: 0x1d7f5, style: "sans-bold", offset: 0x30 },
  { start: 0x1d7f6, end: 0x1d7ff, style: "mono", offset: 0x30 },
];

/** Special (reserved/missing) codepoints that come from the Letterlike Symbols block. */
const SPECIALS: Record<string, { ch: string; style: string }> = {
  "\u210B": { ch: "H", style: "script" }, // ℋ
  "\u2110": { ch: "I", style: "script" }, // ℐ
  "\u2112": { ch: "L", style: "script" }, // ℒ
  "\u211B": { ch: "R", style: "script" }, // ℛ
  "\u212C": { ch: "B", style: "script" }, // ℬ
  "\u2130": { ch: "E", style: "script" }, // ℰ
  "\u2131": { ch: "F", style: "script" }, // ℱ
  "\u2133": { ch: "M", style: "script" }, // ℳ
  "\u212F": { ch: "e", style: "script" }, // ℯ
  "\u210A": { ch: "g", style: "script" }, // ℊ
  "\u2134": { ch: "o", style: "script" }, // ℴ
  "\u212D": { ch: "C", style: "fraktur" }, // ℭ
  "\u210C": { ch: "H", style: "fraktur" }, // ℌ
  "\u2111": { ch: "I", style: "fraktur" }, // ℑ
  "\u211C": { ch: "R", style: "fraktur" }, // ℜ
  "\u2128": { ch: "Z", style: "fraktur" }, // ℨ
  "\u2102": { ch: "C", style: "double-struck" }, // ℂ
  "\u210D": { ch: "H", style: "double-struck" }, // ℍ
  "\u2115": { ch: "N", style: "double-struck" }, // ℕ
  "\u2119": { ch: "P", style: "double-struck" }, // ℙ
  "\u211A": { ch: "Q", style: "double-struck" }, // ℚ
  "\u211D": { ch: "R", style: "double-struck" }, // ℝ
  "\u2124": { ch: "Z", style: "double-struck" }, // ℤ
};

const STYLE_CMD: Record<string, string> = {
  bold: "mathbf",
  italic: "", // default math italic
  "bold-italic": "mathbfit", // via bm/unicode-math; fall back below
  script: "mathcal",
  "bold-script": "mathbfit", // approximation, flagged in diagnostics
  fraktur: "mathfrak",
  "double-struck": "mathbb",
  sans: "mathsf",
  "sans-bold": "mathsfbf",
  "sans-italic": "mathsfit",
  "sans-bold-italic": "mathsfbfit",
  mono: "mathtt",
  upright: "mathrm",
  "bold-greek": "mathbfit", // uppercase Greek bold → \mathbf
  "italic-greek": "", // default italic Greek
  "bold-italic-greek": "mathbfit",
  "sans-greek": "mathsf",
  "sans-bold-greek": "mathsfbf",
};

const GREEK_LOWER: Record<string, string> = {
  "\u03B1": "\\alpha", "\u03B2": "\\beta", "\u03B3": "\\gamma", "\u03B4": "\\delta",
  "\u03B5": "\\epsilon", "\u03F5": "\\varepsilon", "\u03B6": "\\zeta", "\u03B7": "\\eta",
  "\u03B8": "\\theta", "\u03D1": "\\vartheta", "\u03B9": "\\iota", "\u03BA": "\\kappa",
  "\u03F0": "\\varkappa", "\u03BB": "\\lambda", "\u03BC": "\\mu", "\u03BD": "\\nu",
  "\u03BE": "\\xi", "\u03BF": "o", "\u03C0": "\\pi", "\u03D6": "\\varpi",
  "\u03C1": "\\rho", "\u03F1": "\\varrho", "\u03C3": "\\sigma", "\u03C2": "\\varsigma",
  "\u03C4": "\\tau", "\u03C5": "\\upsilon", "\u03C6": "\\phi", "\u03D5": "\\varphi",
  "\u03C7": "\\chi", "\u03C8": "\\psi", "\u03C9": "\\omega",
};

const GREEK_UPPER: Record<string, string> = {
  "\u0393": "\\Gamma", "\u0394": "\\Delta", "\u0398": "\\Theta", "\u039B": "\\Lambda",
  "\u039E": "\\Xi", "\u03A0": "\\Pi", "\u03A3": "\\Sigma", "\u03A5": "\\Upsilon",
  "\u03A6": "\\Phi", "\u03A8": "\\Psi", "\u03A9": "\\Omega",
  "\u0391": "A", "\u0392": "B", "\u0395": "E", "\u0396": "Z", "\u0397": "H",
  "\u0399": "I", "\u039A": "K", "\u039C": "M", "\u039D": "N", "\u039F": "O",
  "\u03A1": "P", "\u03A4": "T", "\u03A7": "X",
};

/** Operators and symbols → LaTeX (R8.5.1). */
const OPERATORS: Record<string, string> = {
  "\u221E": "\\infty", "\u2202": "\\partial", "\u2207": "\\nabla", "\u210F": "\\hbar",
  "\u2135": "\\aleph", "\u2118": "\\wp", "\u2205": "\\varnothing", "\u25B3": "\\triangle",
  "\u00B1": "\\pm", "\u2213": "\\mp", "\u00D7": "\\times", "\u00F7": "\\div",
  "\u00B7": "\\cdot", "\u2217": "\\ast", "\u22C6": "\\star",
  "\u2218": "\\circ", "\u2219": "\\bullet", "\u2295": "\\oplus", "\u2296": "\\ominus",
  "\u2297": "\\otimes", "\u2298": "\\oslash", "\u2299": "\\odot", "\u229A": "\\circledcirc",
  "\u2264": "\\leq", "\u2265": "\\geq", "\u2260": "\\neq", "\u2248": "\\approx",
  "\u2243": "\\simeq", "\u2245": "\\cong", "\u2261": "\\equiv", "\u223C": "\\sim",
  "\u224D": "\\asymp", "\u224A": "\\approxeq", "\u227A": "\\prec", "\u227B": "\\succ",
  "\u227C": "\\precsim", "\u227D": "\\succsim", "\u226A": "\\ll", "\u226B": "\\gg",
  "\u2282": "\\subset", "\u2283": "\\supset", "\u2286": "\\subseteq", "\u2287": "\\supseteq",
  "\u228A": "\\subsetneq", "\u228B": "\\supsetneq", "\u2208": "\\in", "\u220B": "\\ni",
  "\u2229": "\\cap", "\u222A": "\\cup", "\u2220": "\\angle", "\u22A5": "\\perp",
  "\u2225": "\\parallel", "\u2204": "\\nexists", "\u2203": "\\exists",
  "\u2200": "\\forall", "\u2234": "\\therefore", "\u2235": "\\because", "\u2266": "\\leqq",
  "\u2267": "\\geqq", "\u2A7D": "\\leqslant", "\u2A7E": "\\geqslant", "\u2272": "\\lesssim",
  "\u2273": "\\gtrsim", "\u2276": "\\lessgtr", "\u2277": "\\gtrless",
  "\u2190": "\\leftarrow", "\u2191": "\\uparrow", "\u2192": "\\rightarrow", "\u2193": "\\downarrow",
  "\u2194": "\\leftrightarrow", "\u2195": "\\updownarrow", "\u21A6": "\\mapsto",
  "\u21D0": "\\Leftarrow", "\u21D1": "\\Uparrow", "\u21D2": "\\Rightarrow", "\u21D3": "\\Downarrow",
  "\u21D4": "\\Leftrightarrow", "\u21D5": "\\Updownarrow", "\u21CC": "\\rightleftharpoons",
  "\u2211": "\\sum", "\u220F": "\\prod", "\u2210": "\\coprod", "\u222B": "\\int",
  "\u222C": "\\iint", "\u222D": "\\iiint", "\u222E": "\\oint", "\u222F": "\\oiint",
  "\u22C0": "\\bigwedge", "\u22C1": "\\bigvee", "\u22C2": "\\bigcap", "\u22C3": "\\bigcup",
  "\u2A00": "\\bigodot", "\u2A01": "\\bigoplus", "\u2A02": "\\bigotimes",
  "\u2026": "\\ldots", "\u22EF": "\\cdots", "\u22F1": "\\ddots",
  "\u22EE": "\\vdots", "\u00B0": "^{\\circ}", "\u2032": "'", "\u2033": "''",
  "\u2034": "'''", "\u27E8": "\\langle", "\u27E9": "\\rangle",
  "\u2329": "\\langle", "\u232A": "\\rangle",
  "\u2228": "\\vee", "\u2227": "\\wedge", "\u00AC": "\\neg",
  "\u22BB": "\\oplus", "\u22BC": "\\barwedge", "\u22BD": "\\veebar",
  "\u2254": ":=", "\u2255": "=:",
  "\u22C5": "\\cdot",
  "\u2044": "/",
  "\u2215": "/",
};

/** Big operators rendered with limits above/below in display style. */
export const BIG_OPERATORS = new Set([
  "\\sum", "\\prod", "\\coprod", "\\int", "\\iint", "\\iiint", "\\oint", "\\oiint",
  "\\bigwedge", "\\bigvee", "\\bigcap", "\\bigcup", "\\bigodot", "\\bigoplus", "\\bigotimes",
]);

const ACCENTS: Record<string, string> = {
  "\u0302": "\\hat", "\u005E": "\\hat",
  "\u0303": "\\tilde", "\u02DC": "\\tilde",
  "\u0304": "\\bar", "\u00AF": "\\bar",
  "\u0306": "\\breve", "\u02D8": "\\breve",
  "\u0307": "\\dot", "\u0308": "\\ddot", "\u030A": "\\mathring", "\u00B0": "\\mathring",
  "\u0300": "\\grave", "\u0301": "\\acute", "\u030B": "\\acute",
  "\u030C": "\\check", "\u02C7": "\\check",
  "\u20D7": "\\vec",
  "\u23DE": "\\widehat", "\u23DC": "\\widehat",
  "\u23DF": "\\underline", "\u23DD": "\\underline",
  "\u20D6": "\\overleftarrow", "\u20D1": "\\overleftarrow",
  "\u20D0": "\\overleftarrow", "\u20D2": "\\overleftrightarrow",
};

const DELIMITER_CHARS: Record<string, string> = {
  "(": "(", ")": ")", "[": "[", "]": "]", "{": "\\{", "}": "\\}",
  "|": "|", "\u2225": "\\|", "/": "/", "\u2215": "/",
  "\u230A": "\\lfloor", "\u230B": "\\rfloor", "\u2308": "\\lceil", "\u2309": "\\rceil",
  "\u27E8": "\\langle", "\u27E9": "\\rangle", "\u2329": "\\langle", "\u232A": "\\rangle",
  "\u2772": "\\llbracket", "\u2773": "\\rrbracket",
  "\u21E5": "", "\u2191": "\\uparrow", "\u2193": "\\downarrow",
};

const FUNCTION_NAMES = new Set([
  "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan",
  "sinh", "cosh", "tanh", "coth", "ln", "log", "lg", "exp", "lim", "limsup",
  "liminf", "max", "min", "sup", "inf", "det", "dim", "deg", "gcd", "arg", "Pr",
]);

export function isKnownFunction(name: string): boolean {
  return FUNCTION_NAMES.has(name.toLowerCase());
}

export interface AlphaResult {
  latex: string;
  /** True when a font command like \mathbb was emitted (needs amsfonts/amssymb). */
  usedFontCmd: boolean;
  /** Approximated styles recorded for the diagnostics (R8.5.4). */
  approximations: string[];
}

/** Convert one run of math text (OMML m:t contents) to LaTeX. */
export function convertMathText(text: string, opts: { bold?: boolean; italic?: boolean; plain?: boolean } = {}): AlphaResult {
  let out = "";
  let usedFontCmd = false;
  const approximations: string[] = [];
  let i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    const charLen = cp > 0xffff ? 2 : 1;

    // invisible function-apply / joiner characters: strip
    if (cp === 0x2061 || cp === 0x2062 || cp === 0x2063 || cp === 0x2064 || cp === 0x200b) {
      i += charLen;
      continue;
    }

    // letterlike specials first
    const special = SPECIALS[ch];
    if (special) {
      out += `\\${STYLE_CMD[special.style] ?? "mathcal"}{${special.ch}}`;
      usedFontCmd = true;
      i += 1;
      continue;
    }

    // mathematical alphanumeric blocks
    const block = BLOCKS.find((b) => cp >= b.start && cp <= b.end);
    if (block) {
      const idx = cp - block.start;
      let baseCh: string;
      if (cp >= 0x1d6a8 && cp < 0x1d7ce) {
        // Greek blocks: [Α..Ω ×26][α..ω ×26][variant symbols ×6]
        if (idx <= 25) baseCh = String.fromCodePoint(0x391 + idx);
        else if (idx <= 51) baseCh = String.fromCodePoint(0x3b1 + idx - 26);
        else baseCh = ["\u03D1", "\u2207", "\u2202", "\u03F5", "\u03D6", "\u03D1"][idx - 52] ?? "";
        const wrap = block.style.startsWith("bold") ? "\\bm" : block.style.startsWith("sans") ? "\\mathsf" : "";
        if (GREEK_LOWER[baseCh] || GREEK_UPPER[baseCh]) {
          const mapped = GREEK_LOWER[baseCh] ?? GREEK_UPPER[baseCh]!;
          if (wrap && mapped.startsWith("\\") && /^[a-zA-Z]+$/.test(mapped.slice(1))) {
            out += `${wrap}{${mapped}}`;
            usedFontCmd = true;
            approximations.push(`greek style ${block.style}→${wrap}`);
          } else {
            out += mapped;
          }
          i += charLen;
          continue;
        }
        // variant symbols (ϴ ∇ ∂ ϵ ϖ ϑ) map directly, unstyled
        if (baseCh === "") {
          i += charLen;
          continue;
        }
        out += OPERATORS[baseCh] ?? baseCh;
        i += charLen;
        continue;
      } else {
        baseCh = String.fromCharCode(block.offset + idx);
      }
      if (baseCh) {
        const cmd = STYLE_CMD[block.style];
        if (block.style === "italic") {
          // \mathit for non-letters (digits in italic block) else default
          if (/[A-Za-z]/.test(baseCh)) out += baseCh;
          else out += `\\mathit{${baseCh}}`;
        } else if (cmd === "mathbfit" || cmd === "mathsfbfit" || cmd === "mathsfbf" || cmd === "mathsfit" || cmd === "mathsfbf") {
          // Not in core LaTeX: approximate with base styles, record it (R8.5.4)
          approximations.push(`${block.style}→${cmd === "mathbfit" ? "\\mathbf" : "\\mathsf"}`);
          out += cmd === "mathbfit" ? `\\mathbf{${baseCh}}` : `\\mathsf{${baseCh}}`;
          usedFontCmd = true;
        } else if (cmd && cmd !== "") {
          out += `\\${cmd}{${baseCh}}`;
          usedFontCmd = true;
        } else {
          out += baseCh;
        }
      }
      i += charLen;
      continue;
    }

    // Greek
    if (GREEK_LOWER[ch]) {
      out += opts.bold ? `\\mathbf{${GREEK_LOWER[ch]}}` : GREEK_LOWER[ch];
      i += charLen;
      continue;
    }
    if (GREEK_UPPER[ch]) {
      out += opts.bold ? `\\mathbf{${GREEK_UPPER[ch]}}` : GREEK_UPPER[ch];
      i += charLen;
      continue;
    }

    // operators
    if (OPERATORS[ch]) {
      out += OPERATORS[ch];
      i += charLen;
      continue;
    }

    // Latin letters/digits pass through (styling handled by parent)
    if (/[A-Za-z0-9]/.test(ch)) {
      out += ch;
      i += 1;
      continue;
    }

    // everything else: escape TeX-specials so raw text cannot break the math
    if (ch === "%") { out += "\\%"; i += charLen; continue; }
    if (ch === "&") { out += "\\&"; i += charLen; continue; }
    if (ch === "#") { out += "\\#"; i += charLen; continue; }
    if (ch === "_") { out += "\\_"; i += charLen; continue; }
    if (ch === "$") { out += "\\$"; i += charLen; continue; }
    out += ch;
    i += charLen;
  }

  return { latex: out, usedFontCmd, approximations };
}

export { ACCENTS, DELIMITER_CHARS, OPERATORS };
