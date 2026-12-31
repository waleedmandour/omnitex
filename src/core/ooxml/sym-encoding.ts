/**
 * w:sym handling (Phase 1 item 1). Word writes symbol runs as
 * `<w:sym w:font="..." w:char="F0xx"/>` where the codepoint is in the font's
 * legacy encoding. Two well-defined cases:
 *
 *  - Adobe "Symbol" encoding (the default for w:sym without a font, and for
 *    font names containing "Symbol"): a fixed, documented codepoint table
 *    (Greek letters, math operators, arrows) → real Unicode.
 *  - Decorative symbol fonts (Wingdings, Webdings, …): the codepoints have no
 *    Unicode equivalent. Converting them would invent content (P4) — they are
 *    dropped with a ledger row instead (P2).
 */

export const SYMBOL_FONT_HINT = "symbol";

/** Adobe Symbol encoding → Unicode. null = no clean Unicode equivalent. */
const SYMBOL_ENCODING: Record<number, string | null> = {
  // Latin/ASCII identity slots first (digits, space, punctuation); the named
  // entries below override the slots that differ from ASCII.
  ...identityRange(0x20, 0x3f),
  0x22: "\u2200", // ∀
  0x24: "\u2203", // ∃
  0x27: "\u220B", // ∋
  0x2a: "\u2217", // ∗
  0x40: "\u2245", // ≅
  0x41: "\u0391", // Α
  0x42: "\u0392", // Β
  0x43: "\u03A7", // Χ
  0x44: "\u2202", // ∂
  0x45: "\u0395", // Ε
  0x46: "\u03A6", // Φ
  0x47: "\u0393", // Γ
  0x48: "\u0397", // Η
  0x49: "\u0399", // Ι
  0x4a: "\u03D1", // ϑ
  0x4b: "\u039A", // Κ
  0x4c: "\u039B", // Λ
  0x4d: "\u039C", // Μ
  0x4e: "\u039D", // Ν
  0x4f: "\u039F", // Ο
  0x50: "\u03A0", // Π
  0x51: "\u0398", // Θ
  0x52: "\u03A1", // Ρ
  0x53: "\u03A3", // Σ
  0x54: "\u03A4", // Τ
  0x55: "\u03A5", // Υ
  0x56: "\u03C2", // ς
  0x57: "\u03A9", // Ω
  0x58: "\u039E", // Ξ
  0x59: "\u03A8", // Ψ
  0x5a: "\u0396", // Ζ
  0x5c: "\u2234", // ∴
  0x5e: "\u22A5", // ⊥
  0x61: "\u03B1", // α
  0x62: "\u03B2", // β
  0x63: "\u03C7", // χ
  0x64: "\u03B4", // δ
  0x65: "\u03B5", // ε
  0x66: "\u03C6", // φ
  0x67: "\u03B3", // γ
  0x68: "\u03B7", // η
  0x69: "\u03B9", // ι
  0x6a: "\u03D5", // ϕ
  0x6b: "\u03BA", // κ
  0x6c: "\u03BB", // λ
  0x6d: "\u03BC", // µ
  0x6e: "\u03BD", // ν
  0x6f: "\u03BF", // ο
  0x70: "\u03C0", // π
  0x71: "\u03B8", // θ
  0x72: "\u03C1", // ρ
  0x73: "\u03C3", // σ
  0x74: "\u03C4", // τ
  0x75: "\u03C5", // υ
  0x76: "\u03D6", // ϖ
  0x77: "\u03C9", // ω
  0x78: "\u03BE", // ξ
  0x79: "\u03C8", // ψ
  0x7a: "\u03B6", // ζ
  0x7e: "\u223C", // ∼
  0xa1: "\u03D2", // ϒ
  0xa2: "\u2032", // ′
  0xa3: "\u2264", // ≤
  0xa4: "\u2044", // ⁄
  0xa5: "\u221E", // ∞
  0xab: "\u2194", // ↔
  0xac: "\u2190", // ←
  0xad: "\u2191", // ↑
  0xae: "\u2192", // →
  0xaf: "\u2193", // ↓
  0xb0: "\u00B0", // °
  0xb1: "\u00B1", // ±
  0xb2: "\u2033", // ″
  0xb3: "\u2265", // ≥
  0xb4: "\u00D7", // ×
  0xb5: "\u221D", // ∝
  0xb6: "\u2202", // ∂
  0xb7: "\u2022", // •
  0xb8: "\u00F7", // ÷
  0xb9: "\u2260", // ≠
  0xba: "\u2261", // ≡
  0xbb: "\u2248", // ≈
  0xbc: "\u2026", // …
  0xc0: "\u2135", // ℵ
  0xc1: "\u2111", // ℑ
  0xc2: "\u211C", // ℜ
  0xc3: "\u2118", // ℘
  0xc4: "\u2297", // ⊗
  0xc5: "\u2295", // ⊕
  0xc6: "\u2205", // ∅
  0xc7: "\u2229", // ∩
  0xc8: "\u222A", // ∪
  0xc9: "\u2283", // ⊃
  0xca: "\u2287", // ⊇
  0xcb: "\u2284", // ⊄
  0xcc: "\u2282", // ⊂
  0xcd: "\u2286", // ⊆
  0xce: "\u2208", // ∈
  0xcf: "\u2209", // ∉
  0xd0: "\u2220", // ∠
  0xd1: "\u2207", // ∇
  0xd5: "\u220F", // ∏
  0xd6: "\u221A", // √
  0xd7: "\u22C5", // ∙
  0xd8: "\u00AC", // ¬
  0xd9: "\u2227", // ∧
  0xda: "\u2228", // ∨
  0xdb: "\u21D4", // ⇔
  0xdc: "\u21D0", // ⇐
  0xdd: "\u21D1", // ⇑
  0xde: "\u21D2", // ⇒
  0xdf: "\u21D3", // ⇓
  0xe0: "\u25CA", // ◊
  0xe1: "\u27E8", // ⟨
  0xe5: "\u2211", // ∑
  0xf1: "\u2032", // ′ (prime variant slot)
  0xfb: "\u2322", // ⌢
  0xfc: "\u2323", // ⌣
  0x3c: "<",
  0x3d: "=",
  0x3e: ">",
  0x5b: "[",
  0x5d: "]",
  0x5f: "_",
  0x7b: "{",
  0x7c: "|",
  0x7d: "}",
};

function identityRange(from: number, to: number): Record<number, string> {
  const out: Record<number, string> = {};
  for (let c = from; c <= to; c++) out[c] = String.fromCodePoint(c);
  return out;
}

/** True when a w:sym font name resolves via the Adobe Symbol encoding. */
export function isSymbolEncodingFont(font: string | null | undefined): boolean {
  if (!font) return true; // Word writes no w:font when the Symbol font is meant
  return font.toLowerCase().includes(SYMBOL_FONT_HINT);
}

export interface SymCharResult {
  /** Unicode text, or null when the glyph has no honest equivalent. */
  text: string | null;
}

/** Resolve a w:sym @char (hex, e.g. "F044") under its font. */
export function symCharToUnicode(font: string | null | undefined, hexChar: string): SymCharResult {
  const raw = hexChar.replace(/^0x/i, "").trim();
  if (!/^[0-9a-fA-F]{1,6}$/.test(raw)) return { text: null };
  const code = parseInt(raw, 16);
  if (Number.isNaN(code)) return { text: null };
  if (!isSymbolEncodingFont(font)) return { text: null }; // decorative font: never invent a glyph
  // Word's Symbol font codepoints live in the F000 plane
  const effective = code >= 0xf000 ? code - 0xf000 : code;
  const mapped = SYMBOL_ENCODING[effective];
  return { text: mapped ?? null };
}
