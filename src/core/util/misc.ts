/**
 * Deterministic helpers used across the core (P6: no locale APIs, no wall clock).
 */

/** UTF-8 NFC normalisation — used for comparison only, never to rewrite source text. */
export function nfc(s: string): string {
  return s.normalize("NFC");
}

/**
 * ASCII fold table for cite keys (R8.4.6): a fixed table, never a locale API.
 * Covers Latin-1 accented letters and common transliteration conventions.
 */
const FOLD_TABLE: Record<string, string> = {
  à: "a", á: "a", â: "a", ã: "a", ä: "a", å: "a", ā: "a", ă: "a", ą: "a", ǎ: "a", æ: "ae",
  ç: "c", ć: "c", ĉ: "c", ċ: "c", č: "c",
  ď: "d", đ: "d", ð: "d",
  è: "e", é: "e", ê: "e", ë: "e", ē: "e", ĕ: "e", ė: "e", ě: "e", ę: "e",
  ĝ: "g", ğ: "g", ġ: "g", ģ: "g",
  ĥ: "h",
  ì: "i", í: "i", î: "i", ï: "i", ĩ: "i", ī: "i", ĭ: "i", į: "i", ı: "i", ǐ: "i",
  ĵ: "j", Ĵ: "J",
  ķ: "k",
  ĺ: "l", ļ: "l", ł: "l", ŀ: "n",
  ñ: "n", ń: "n", ņ: "n", ň: "n",
  ò: "o", ó: "o", ô: "o", õ: "o", ö: "o", ø: "o", ō: "o", ŏ: "o", ő: "o", œ: "oe", ǒ: "o",
  ù: "u", ú: "u", û: "u", ü: "u", ū: "u", ŭ: "u", ű: "u", ů: "u", ų: "u", ǔ: "u",
  ý: "y", ÿ: "y",
  ž: "z", ź: "z", ż: "z", þ: "th", ß: "ss", ş: "s", ș: "s", š: "s", ś: "s",
  ţ: "t", ț: "t", ŧ: "t",
};

/** Fold a string to ASCII; non-Latin characters are dropped. */
export function asciiFold(s: string): string {
  let out = "";
  for (const ch of s.toLowerCase()) {
    if (/[a-z0-9]/.test(ch)) out += ch;
    else if (ch in FOLD_TABLE) out += FOLD_TABLE[ch]!;
  }
  return out;
}

/** Small stable SHA-256 wrapper over Node crypto. */
export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const { createHash } = await import("node:crypto");
  const h = createHash("sha256");
  h.update(data);
  return h.digest("hex");
}

/** Synchronous SHA-256 (uses require once, cached). */
import { createHash } from "node:crypto";
export function sha256HexSync(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

/** Clamp an excerpt to `max` characters, appending an ellipsis marker when cut (R8.2.4). */
export function excerpt(s: string, max = 60): string {
  const flat = s.replace(/\s+/g, " ");
  if (flat.length <= max) return flat;
  return flat.slice(0, max - 1) + "…";
}

/** Stable deep-compare for tests and determinism assertions. */
export function stableStringify(value: unknown): string {
  // Canonical JSON: keys sorted, no insignificant whitespace (R8.11.2).
  return JSON.stringify(sortDeep(value));
}

function sortDeep(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o).sort()) out[k] = sortDeep(o[k]);
    return out;
  }
  return v;
}
