/**
 * Payload safety for citation-plugin data (R8.4.2).
 *
 * - Base64: standard and URL-safe alphabets, padding tolerant, ≤ 1 MiB decoded.
 * - UTF-8 with BOM, or UTF-16 (LE/BE) fallback.
 * - Guarded JSON: __proto__/constructor/prototype keys dropped, depth and size
 *   capped. An unknown payload shape yields a diagnostic, never a crash.
 */

export const MAX_DECODED_PAYLOAD = 1024 * 1024; // 1 MiB

export class PayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PayloadError";
  }
}

/** Base64 decode, standard or URL-safe alphabet, padding tolerant. */
export function decodeBase64Lenient(s: string): Uint8Array | null {
  const cleaned = s.replace(/\s+/g, "");
  const std = cleaned.replace(/-/g, "+").replace(/_/g, "/");
  try {
    const bin = atobLenient(std);
    if (bin === null) return null;
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function atobLenient(s: string): string | null {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
  if (typeof globalThis.atob === "function") {
    try {
      return globalThis.atob(s);
    } catch {
      return null;
    }
  }
  return null;
}

/** Decode payload bytes: UTF-8 (BOM tolerated) with UTF-16 LE/BE fallback. */
export function decodeTextPayload(bytes: Uint8Array): string | null {
  if (bytes.length > MAX_DECODED_PAYLOAD) return null;
  const tdUtf8 = new TextDecoder("utf-8", { fatal: true });
  let slice = bytes;
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    slice = bytes.subarray(3);
  }
  try {
    return tdUtf8.decode(slice);
  } catch {
    try {
      return new TextDecoder("utf-16le", { fatal: true }).decode(slice);
    } catch {
      try {
        return new TextDecoder("utf-16be", { fatal: true }).decode(slice);
      } catch {
        return null;
      }
    }
  }
}

/** Guarded JSON.parse: size cap, depth cap, prototype-pollution keys dropped. */
export function safeJsonParse(
  text: string,
  opts: { maxSize?: number; maxDepth?: number } = {},
): { ok: true; value: unknown } | { ok: false; error: string } {
  const maxSize = opts.maxSize ?? MAX_DECODED_PAYLOAD;
  const maxDepth = opts.maxDepth ?? 64;
  if (text.length > maxSize) return { ok: false, error: "payload exceeds the size cap" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "invalid JSON" };
  }
  const dropped = { count: 0 };
  const clean = sanitize(parsed, 0, maxDepth, dropped);
  if (dropped.count > 0 && dropped.count >= Number.MAX_SAFE_INTEGER) {
    return { ok: false, error: "payload too deep" };
  }
  return { ok: true, value: clean };
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function sanitize(v: unknown, depth: number, maxDepth: number, dropped: { count: number }): unknown {
  if (depth > maxDepth) {
    dropped.count = Number.MAX_SAFE_INTEGER;
    return null;
  }
  if (Array.isArray(v)) {
    return v.map((x) => sanitize(x, depth + 1, maxDepth, dropped));
  }
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (FORBIDDEN_KEYS.has(k)) {
        dropped.count++;
        continue;
      }
      out[k] = sanitize(val, depth + 1, maxDepth, dropped);
    }
    return out;
  }
  return v;
}
