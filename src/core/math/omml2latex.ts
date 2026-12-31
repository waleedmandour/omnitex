/**
 * OMML → LaTeX converter (R8.5.1). Walks the m:* tree of one m:oMath and
 * emits LaTeX. Unknown constructs degrade to a visible [[FORMULA]] placeholder
 * (never invented math, R8.5.4) with a diagnostic. Fonts used: amsmath,
 * amssymb, amsfonts, bm — declared by every target preamble.
 */

import type { XElement } from "../ooxml/xml-parser.js";
import {
  ACCENTS,
  DELIMITER_CHARS,
  convertMathText,
  isKnownFunction,
} from "./unicode-math.js";

export interface MathConversionResult {
  latex: string;
  diagnostics: string[];
}

export const FORMULA_PLACEHOLDER = "\\text{[[FORMULA]]}";

export class MathConversionError extends Error {}

/* ------------------------------------------------------- math-mode escaping -- */

/** Escape TeX-special characters inside math text (rare but possible). */
function escapeMathAtom(s: string): string {
  let out = "";
  for (const ch of s) {
    switch (ch) {
      case "&":
        out += "\\&";
        break;
      case "%":
        out += "\\%";
        break;
      case "#":
        out += "\\#";
        break;
      case "_":
        out += "\\_";
        break;
      case "{":
        out += "\\{";
        break;
      case "}":
        out += "\\}";
        break;
      case "~":
        out += "\\text{\\textasciitilde}";
        break;
      case "^":
        out += "\\text{\\textasciicircum}";
        break;
      case "\\":
        out += "\\text{\\textbackslash}";
        break;
      case "$":
        out += "\\$";
        break;
      default:
        out += ch;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ runner -- */

export function ommlToLatex(oMath: XElement): MathConversionResult {
  const ctx: Ctx = { diagnostics: [] };
  const latex = convertChildren(oMath, ctx);
  return { latex: latex.trim().replace(/\s+/g, " "), diagnostics: ctx.diagnostics };
}

interface Ctx {
  diagnostics: string[];
}

function firstChild(el: XElement, name: string): XElement | null {
  return el.childByLocal(name);
}

/** Children of an m:e-like element converted in order. */
function convertChildren(el: XElement, ctx: Ctx): string {
  let out = "";
  for (const c of el.children) {
    if (c.kind !== "element") continue;
    out += convertNode(c, ctx);
  }
  return out;
}

function convertNode(el: XElement, ctx: Ctx): string {
  switch (el.local) {
    case "r":
      return convertRun(el, ctx);
    case "f":
      return convertFraction(el, ctx);
    case "sSup":
      return `${wrapArg(el, "e", ctx)}^{${wrapScript(el, "sup", ctx)}}`;
    case "sSub":
      return `${wrapArg(el, "e", ctx)}_{${wrapScript(el, "sub", ctx)}}`;
    case "sSubSup":
      return `${wrapArg(el, "e", ctx)}_{${wrapScript(el, "sub", ctx)}}^{${wrapScript(el, "sup", ctx)}}`;
    case "sPre":
      return `{}_{${wrapScript(el, "sub", ctx)}}^{${wrapScript(el, "sup", ctx)}}${wrapArg(el, "e", ctx)}`;
    case "rad":
      return convertRadical(el, ctx);
    case "d":
      return convertDelimited(el, ctx);
    case "nary":
      return convertNary(el, ctx);
    case "limLow":
      return `\\underset{${wrapScript(el, "lim", ctx)}}{${stripBracesOrEmpty(wrapArg(el, "e", ctx))}}`;
    case "limUpp":
      return `\\overset{${wrapScript(el, "lim", ctx)}}{${stripBracesOrEmpty(wrapArg(el, "e", ctx))}}`;
    case "bar":
      return convertBar(el, ctx);
    case "acc":
      return convertAccent(el, ctx);
    case "groupChr":
      return convertGroupChar(el, ctx);
    case "mat":
      return convertMatrix(el, ctx);
    case "eqArr":
      return convertEqArray(el, ctx);
    case "box":
      return wrapArg(el, "e", ctx);
    case "borderBox":
      return `\\boxed{${wrapArg(el, "e", ctx)}}`;
    case "phant":
      return `\\phantom{${wrapArg(el, "e", ctx)}}`;
    case "func":
      return convertFunction(el, ctx);
    case "oMath":
      return convertChildren(el, ctx);
    case "ctrlPr":
    case "argPr":
    case "rPr":
    case "fPr":
    case "sSupPr":
    case "sSubPr":
    case "sSubSupPr":
    case "sPrePr":
    case "radPr":
    case "dPr":
    case "naryPr":
    case "limLowPr":
    case "limUppPr":
    case "barPr":
    case "accPr":
    case "groupChrPr":
    case "matPr":
    case "eqArrPr":
    case "borderBoxPr":
    case "phantPr":
    case "boxPr":
    case "funcPr":
    case "mr":
      return "";
    default:
      ctx.diagnostics.push(`unsupported OMML construct m:${el.local} — placeholder emitted`);
      return FORMULA_PLACEHOLDER;
  }
}

/* --------------------------------------------------------------- run text -- */

function convertRun(el: XElement, ctx: Ctx): string {
  const rPr = firstChild(el, "rPr");
  const nor = rPr?.childByLocal("nor")?.attrByLocal("val");
  const sty = rPr?.childByLocal("sty")?.attrByLocal("val");
  const tEl = firstChild(el, "t");
  const raw = tEl?.textContent ?? "";
  if (raw === "") return "";
  if (nor === "on" || nor === "1") {
    // normal text run → upright text
    return `\\text{${escapeMathAtom(raw)}}`;
  }
  const converted = convertMathText(raw);
  for (const a of converted.approximations) {
    ctx.diagnostics.push(`math font approximation: ${a}`);
  }
  const body = converted.latex; // already self-escaped by convertMathText
  switch (sty) {
    case "p":
      return `\\mathrm{${body}}`;
    case "b":
      return `\\mathbf{${body}}`;
    case "bi":
      return `\\bm{${body}}`;
    default:
      return body;
  }
}

/* ------------------------------------------------------------------ pieces -- */

function wrapArg(el: XElement, name: string, ctx: Ctx): string {
  const arg = firstChild(el, name);
  if (!arg) return "{}";
  const inner = convertChildren(arg, ctx);
  if (inner === "") return "{}";
  return `{${inner}}`;
}

function wrapScript(el: XElement, name: string, ctx: Ctx): string {
  const script = firstChild(el, name);
  if (!script) return "";
  const inner = convertChildren(script, ctx);
  return inner === "" ? "" : inner;
}

function convertFraction(el: XElement, ctx: Ctx): string {
  const type = el.childByLocal("fPr")?.childByLocal("type")?.attrByLocal("val");
  const num = wrapArg(el, "num", ctx);
  const den = wrapArg(el, "den", ctx);
  if (type === "beV") {
    return `\\left(${stripBraces(num)} \\middle/ ${stripBraces(den)}\\right)`;
  }
  if (type === "lin") {
    return `${stripBraces(num)}/${stripBraces(den)}`;
  }
  // "bar" and absent type → \frac; "skw" → \frac (visual approximation, noted)
  void type;
  return `\\frac${num}${den}`;
}

function stripBracesOrEmpty(s: string): string {
  if (s === "{}") return "{}";
  return stripBraces(s);
}

function stripBraces(s: string): string {
  return s.startsWith("{") && s.endsWith("}") ? s.slice(1, -1) : s === "{}" ? "" : s;
}

function convertRadical(el: XElement, ctx: Ctx): string {
  const degHide = el.childByLocal("radPr")?.childByLocal("degHide")?.attrByLocal("val");
  const deg = firstChild(el, "deg");
  const e = wrapArg(el, "e", ctx);
  if (degHide === "on" || degHide === "1" || !deg || deg.textContent.trim() === "") {
    return `\\sqrt${e}`;
  }
  return `\\sqrt[${convertChildren(deg, ctx).trim()}]${e}`;
}

function convertDelimited(el: XElement, ctx: Ctx): string {
  const dPr = el.childByLocal("dPr");
  const begChr = dPr?.childByLocal("begChr")?.attrByLocal("val") ?? "(";
  const endChr = dPr?.childByLocal("endChr")?.attrByLocal("val") ?? ")";
  const sepChr = dPr?.childByLocal("sepChr")?.attrByLocal("val") ?? "|";
  const args = el.childrenByLocal("e");
  const parts = args.map((a) => convertChildren(a, ctx));
  // "|" delimiters are tall bars, not separators
  const sep = parts.length > 1 ? (sepChr === "|" ? "\\middle|" : escapeMathAtom(sepChr)) : "";
  const beg = DELIMITER_CHARS[begChr] ?? escapeMathAtom(begChr);
  const end = DELIMITER_CHARS[endChr] ?? escapeMathAtom(endChr);
  if (begChr === "" && endChr === "") {
    return `{${parts.join(sep)}}`;
  }
  return `\\left${beg || "."}${parts.join(sep)}\\right${end || "."}`;
}

function convertNary(el: XElement, ctx: Ctx): string {
  const naryPr = el.childByLocal("naryPr");
  const chr = naryPr?.childByLocal("chr")?.attrByLocal("val") ?? "\u222B"; // default ∫ per OOXML spec
  const subHide = naryPr?.childByLocal("subHide")?.attrByLocal("val") === "on";
  const supHide = naryPr?.childByLocal("supHide")?.attrByLocal("val") === "on";
  // already self-escaped by convertMathText (Phase 2 item 12); the
  // BIG_OPERATORS check only existed to skip a second escaping pass
  const op = convertMathText(chr).latex;
  const sub = wrapScript(el, "sub", ctx);
  const sup = wrapScript(el, "sup", ctx);
  let out = op;
  if (!subHide && sub !== "") out += `_{${sub}}`;
  if (!supHide && sup !== "") out += `^{${sup}}`;
  out += ` ${wrapArg(el, "e", ctx)}`;
  return out;
}

function convertBar(el: XElement, ctx: Ctx): string {
  const pos = el.childByLocal("barPr")?.childByLocal("pos")?.attrByLocal("val");
  const e = wrapArg(el, "e", ctx);
  return pos === "bot" ? `\\underline${e}` : `\\overline${e}`;
}

function convertAccent(el: XElement, ctx: Ctx): string {
  const chr = el.childByLocal("accPr")?.childByLocal("chr")?.attrByLocal("val") ?? "\u0302";
  const cmd = ACCENTS[chr];
  const e = wrapArg(el, "e", ctx);
  if (!cmd) {
    ctx.diagnostics.push(`unknown accent character U+${chr.codePointAt(0)!.toString(16)} — placeholder emitted`);
    return FORMULA_PLACEHOLDER;
  }
  if (e === "{}") return cmd.slice(1);
  return `${cmd}${e}`;
}

function convertGroupChar(el: XElement, ctx: Ctx): string {
  const chr = el.childByLocal("groupChrPr")?.childByLocal("chr")?.attrByLocal("val") ?? "\u23DF";
  const e = wrapArg(el, "e", ctx);
  const limEl = firstChild(el, "lim");
  const lim = limEl ? convertChildren(limEl, ctx) : "";
  const body = e === "{}" ? "" : stripBraces(e);
  if (chr === "\u23DF") {
    return lim ? `\\underbrace{${body}}_{${lim}}` : `\\underbrace{${body}}`;
  }
  if (chr === "\u23DE") {
    return lim ? `\\overbrace{${body}}^{${lim}}` : `\\overbrace{${body}}`;
  }
  // convertMathText output is already self-escaped — running escapeMathAtom
  // over it turned "\rightarrow" into "\text{\textbackslash}rightarrow"
  // (garbled output; Phase 2 item 12)
  const op = convertMathText(chr).latex;
  return lim ? `\\overset{${op}}{${body}}` : `\\overset{\\text{${op}}}{${body}}`;
}

function convertMatrix(el: XElement, ctx: Ctx): string {
  const rows = el.childrenByLocal("mr");
  if (rows.length === 0) return "{}";
  const rowTex = rows.map((r) =>
    r.childrenByLocal("e")
      .map((c) => convertChildren(c, ctx))
      .join(" & "),
  );
  return `\\begin{matrix}\n  ${rowTex.join(" \\\\\n  ")}\n\\end{matrix}`;
}

function convertEqArray(el: XElement, ctx: Ctx): string {
  const rows = el.childrenByLocal("e");
  if (rows.length === 0) return "{}";
  // Word marks alignment points inside eqArr rows with "&" in m:t text.
  // convertRun escapes it to \& — restore real alignment markers and switch
  // to the aligned environment so the alignment survives (Phase 2 item 12).
  const hasAlignment = rows.some((r) => r.textContent.includes("&"));
  const rowTex = rows
    .map((r) => {
      const tex = convertChildren(r, ctx);
      return hasAlignment ? tex.replace(/\\&/g, "&") : tex;
    })
    .join(" \\\\ ");
  return hasAlignment
    ? `\\begin{aligned}${rowTex}\\end{aligned}`
    : `\\begin{gathered}${rowTex}\\end{gathered}`;
}

function convertFunction(el: XElement, ctx: Ctx): string {
  const fName = firstChild(el, "fName");
  const e = wrapArg(el, "e", ctx);
  if (!fName) return e;
  const nameText = fName.textContent.trim();
  if (isKnownFunction(nameText)) {
    const name = nameText.toLowerCase();
    // lim-family functions take limits below via \lim; others use thin space
    return `\\${name}\\,${stripBraces(e)}`;
  }
  return `\\mathrm{${convertMathText(nameText).latex}}${e}`;
}
