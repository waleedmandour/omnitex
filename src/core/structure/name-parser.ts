/**
 * Person-name parsing (R8.3.4): particles kept, literal never reordered (P4),
 * ORCID/email/suffix extracted, organisations preserved as literal.
 */

import type { Person } from "../model/ir.js";

const PARTICLES = new Set([
  "van", "von", "de", "del", "della", "der", "di", "da", "dos", "das",
  "bin", "ibn", "bint", "al", "el", "la", "le", "du", "den", "ter", "ten",
  "of", "the", "af", "av", "op", "zu", "vom", "y", "e", "mac",
]);

const SUFFIXES = new Set(["Jr", "Sr", "II", "III", "IV"]);

const ORCID_RE = /\b(\d{4}-\d{3,4}-\d{3,4}-\d{3,4}[\dXx])\b/;
const EMAIL_RE = /\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/;

export function parsePerson(literalRaw: string, confidence = 0.9): Person {
  const literal = literalRaw.replace(/\s+/g, " ").trim();
  const orcid = literalRaw.match(ORCID_RE)?.[1] ?? null;
  const email = literalRaw.match(EMAIL_RE)?.[1]?.toLowerCase() ?? null;
  let namePart = literal
    .replace(ORCID_RE, " ")
    .replace(EMAIL_RE, " ")
    // Unicode superscript digits are affiliation marks, never name characters
    // (Phase 1 item 7)
    .replace(/[\u00B0\u00B9\u00B2\u00B3\u2070-\u2079\u207F]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  // strip markers used for affiliation links (never part of the name):
  // dagger-style symbols and 1–2 trailing digits after a space
  namePart = namePart.replace(/(?:\s*\d{1,2}|\s*[*†‡§¶])+$/u, "").trim();
  // organisations: contain an "&" or an institutional word
  if (/&/.test(namePart) || /\b(university|institute|department|college|center|centre|laborator|academy|hospital|company|corporation|agency|ministry|council|foundation|society|organization|organisation|association|bureau|commission|union)\b/i.test(namePart)) {
    return mk(namePart, null, null, null, confidence, literal);
  }
  // "Family, Jr, Given" (BibTeX order)
  const bibtexOrder = namePart.match(/^([^,]+),\s*(Jr\.?|Sr\.?|II|III|IV),\s*(.+)$/);
  let suffix: string | null = null;
  let working = namePart;
  if (bibtexOrder) {
    working = `${bibtexOrder[3]!.trim()} ${bibtexOrder[1]!.trim()}`;
    suffix = bibtexOrder[2]!.replace(/\.$/, "");
  }
  // "Family, Given"
  const commaSplit = working.split(/,\s*/);
  if (commaSplit.length === 2 && commaSplit[1]!.length > 0) {
    const parts = tokenize(commaSplit[0]!);
    const particles = parts.filter((p) => PARTICLES.has(p.toLowerCase()));
    const rest = parts.filter((p) => !PARTICLES.has(p.toLowerCase()));
    return mk(
      commaSplit[1]!.trim(),
      lastOf(rest),
      particles.join(" ") || null,
      suffix,
      confidence,
      literal,
      orcid,
      email,
    );
  }
  const parts = tokenize(working);
  if (parts.length === 0) return mk(literal, null, null, null, confidence, literal);
  if (parts.length === 1) {
    return mk(null, parts[0]!, null, null, confidence * 0.7, literal, orcid, email);
  }
  // walk from the end: trailing suffix, then family, then particles, then given
  let end = parts.length - 1;
  if (SUFFIXES.has(parts[end]!)) {
    suffix = parts[end]!;
    end--;
  }
  const family = parts[end]!;
  end--;
  const particleTokens: string[] = [];
  while (end >= 0 && PARTICLES.has(parts[end]!.toLowerCase())) {
    particleTokens.unshift(parts[end]!);
    end--;
  }
  const given = end >= 0 ? parts.slice(0, end + 1).join(" ") : null;
  return mk(given, family, particleTokens.join(" ") || null, suffix, confidence, literal, orcid, email);
}

function tokenize(s: string): string[] {
  return s.split(/\s+/).filter(Boolean);
}

function lastOf(arr: string[]): string | null {
  return arr.length > 0 ? arr[arr.length - 1]! : null;
}

function mk(
  given: string | null,
  family: string | null,
  particle: string | null,
  suffix: string | null,
  confidence: number,
  literal: string,
  orcid: string | null = null,
  email: string | null = null,
): Person {
  return {
    given,
    particle,
    family,
    suffix,
    literal,
    email,
    orcid,
    corresponding: false,
    equalContribution: false,
    confidence,
    origin: "rule",
  };
}

export function parsePersonList(literal: string, confidence = 0.8): Person[] {
  return literal
    .split(/\s*[;,·]\s*|\s+and\s+|\s*&\s*/)
    .map((s) => s.trim())
    .filter((s) => s.length > 1)
    .map((s) => parsePerson(s, confidence));
}
