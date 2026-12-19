/**
 * Heading detection (R8.3.1) and declaration-heading tables (R8.3.3).
 * Precedence per the brief: named heading styles (including zh/ar Word style
 * names) with n ≤ 3, then explicit outline level, then numbered typed prefixes,
 * then ALL-CAPS short paragraphs, then bold-only short paragraphs
 * (promoteBoldHeadings, confidence ≤ 0.6 → review row).
 */

import type { HeadingBlock, ParagraphBlock } from "../model/ir.js";
import { textOfRuns } from "../util/doc.js";
import type { DeclarationKind } from "../model/ir.js";

export const HEADING_MAX_TEXT = 150;

/**
 * English/Chinese/Arabic heading style names seen in real documents.
 * Title/Subtitle styles are deliberately NOT here — they belong to the front
 * matter, not the sectioning (R8.3.2 vs R8.3.1).
 */
const HEADING_STYLE_RES: Array<{ re: RegExp; level: (m: RegExpMatchArray) => number }> = [
  { re: /^(?:heading|标题|عنوان)\s*([1-9])$/i, level: (m) => Number(m[1]) },
  { re: /^heading([1-9])$/i, level: (m) => Number(m[1]) },
  { re: /^berschrift\s*([1-9])$/i, level: (m) => Number(m[1]) },
];

const TYPED_NUMBER_RE = /^(?:(\d{1,2}(?:\.\d{1,2}){0,3})|[IVXLCDM]{1,7}|[A-Z])\s*[.)、]\s+/u;
const ROMAN_ONLY_RE = /^[IVXLCDM]{1,7}\s*[.)、]\s+/u;

export interface HeadingDecision {
  level: number | null;
  confidence: number;
  origin: "rule";
  numbered: boolean;
  typedNumber: string | null;
  boldOnly: boolean;
  reason: string;
}

/** Decide whether a paragraph is a heading, and at which level (R8.3.1). */
export function decideHeading(p: ParagraphBlock, styleOutlineLevel: number | null): HeadingDecision {
  const text = textOfRuns(p.runs).trim();
  const tooLong = text.length === 0 || text.length > HEADING_MAX_TEXT || text.endsWith(".");

  // 1. Named heading styles (highest precedence).
  if (p.styleId) {
    for (const { re, level } of HEADING_STYLE_RES) {
      const m = p.styleId.match(re);
      if (m) {
        return {
          level: Math.min(level(m), 6),
          confidence: 0.95,
          origin: "rule",
          numbered: p.numId !== null,
          typedNumber: null,
          boldOnly: false,
          reason: "named heading style",
        };
      }
    }
  }

  // 2. Explicit outline level from style or direct formatting.
  const ol = p.outlineLevel ?? styleOutlineLevel;
  if (ol !== null && ol >= 0 && ol <= 5 && !tooLong) {
    return {
      level: ol + 1,
      confidence: 0.9,
      origin: "rule",
      numbered: p.numId !== null,
      typedNumber: null,
      boldOnly: false,
      reason: "outline level",
    };
  }

  if (tooLong) {
    return { level: null, confidence: 0, origin: "rule", numbered: false, typedNumber: null, boldOnly: false, reason: "not a heading" };
  }

  const hasTyped = TYPED_NUMBER_RE.test(text);

  // 3. ALL-CAPS short line.
  const letters = text.replace(/[^\p{L}]/gu, "");
  if (letters.length >= 3 && letters === letters.toUpperCase() && letters.length <= 60) {
    return {
      level: 1,
      confidence: 0.6,
      origin: "rule",
      numbered: hasTyped,
      typedNumber: typedNumber(text),
      boldOnly: false,
      reason: "all-caps short line",
    };
  }

  // 4. Bold-only short line (promoteBoldHeadings) — possibly with a typed number.
  const runs = p.runs.filter((r) => r.kind === "text" && r.text.trim() !== "");
  if (runs.length > 0 && runs.every((r) => r.kind === "text" && r.bold)) {
    // Title-case or Numbered bold lines are strong; plain bold mid-sentence-ish text weaker.
    const looksLikeTitle = /^[A-Z0-9]/.test(text) && !/[.;]$/.test(text);
    return {
      level: 2,
      confidence: hasTyped ? 0.6 : looksLikeTitle ? 0.55 : 0.35,
      origin: "rule",
      numbered: hasTyped,
      typedNumber: typedNumber(text),
      boldOnly: true,
      reason: "bold-only short line",
    };
  }

  // 5. Typed numbered line that starts bold-ish is caught above; bare numbered lines low.
  if (hasTyped && text.length <= 80 && !/[.]$/.test(text)) {
    return {
      level: 2,
      confidence: 0.45,
      origin: "rule",
      numbered: true,
      typedNumber: typedNumber(text),
      boldOnly: false,
      reason: "typed numbering",
    };
  }

  return { level: null, confidence: 0, origin: "rule", numbered: false, typedNumber: null, boldOnly: false, reason: "not a heading" };
}

/** Extract a typed leading number like "3.2" / "IV." from heading text. */
export function typedNumber(text: string): string | null {
  const m = text.match(TYPED_NUMBER_RE);
  return m ? m[1] ?? null : null;
}

export function isRomanTyped(text: string): boolean {
  return ROMAN_ONLY_RE.test(text);
}

/** Build the heading block once a decision exists (confidence gate applied by caller). */
export function makeHeading(p: ParagraphBlock, d: HeadingDecision, text: string): HeadingBlock {
  return {
    kind: "heading",
    paraIndex: p.paraIndex,
    level: Math.max(1, Math.min(6, d.level ?? 2)),
    text: text.replace(TYPED_NUMBER_RE, "").trim(),
    numbered: d.numbered,
    confidence: d.confidence,
    origin: d.origin,
    boldOnly: d.boldOnly,
  };
}

/* ------------------------------------------------------- declarations (R8.3.3) -- */

interface DeclarationPattern {
  kind: DeclarationKind;
  res: RegExp[];
}

const DECLARATION_PATTERNS: DeclarationPattern[] = [
  {
    kind: "funding",
    res: [/^funding\b/i, /^financial support\b/i, /^grant information\b/i, /^基金|资助|经费/, /^التمويل|الممولة|الدعم المالي/],
  },
  {
    kind: "acknowledgements",
    res: [/^acknowledg/i, /^致谢|^感谢/, /^الشكر|^شكر وتقدير|^التقدير/],
  },
  {
    kind: "author-contributions",
    res: [/^author contributions?\b/i, /^contributors?\b/i, /^authors' contributions?\b/i, /^authorship\b/i, /^作者贡献|^作者的贡献/, /^مساهمات المؤلف|^إسهامات المؤلف/],
  },
  {
    kind: "conflict-of-interest",
    res: [/^conflicts? of interest\b/i, /^competing interests?\b/i, /^interest statement\b/i, /^declaration of interest/i, /^利益冲突/, /^تعارض المصالح|^تضارب المصالح|^صراع المصالح/],
  },
  {
    kind: "ethics",
    res: [/^ethics\b/i, /^ethical approval\b/i, /^ethics statement\b/i, /^informed consent\b/i, /^伦理/, /^الاعتبارات الأخلاقية|^الموافقة المستنيرة|^أخلاقيات البحث/],
  },
  {
    kind: "data-availability",
    res: [/^data availability\b/i, /^availability of (data|materials)\b/i, /^data sharing\b/i, /^数据可用|^数据可获得/, /^توفر البيانات|^إتاحة البيانات|^توافر البيانات/],
  },
];

/** Classify a back-matter heading (R8.3.3); null → ordinary section. */
export function classifyDeclarationHeading(text: string): DeclarationKind | null {
  const t = text.replace(/^[\dIVXivx\s.)、]+/, "").trim();
  for (const { kind, res } of DECLARATION_PATTERNS) {
    for (const re of res) {
      if (re.test(t)) return kind;
    }
  }
  return null;
}

/** Default heading text for a declaration kind (used when Word had no heading). */
export const DECLARATION_DEFAULT_HEADINGS: Record<DeclarationKind, string> = {
  funding: "Funding",
  acknowledgements: "Acknowledgements",
  "author-contributions": "Author contributions",
  "conflict-of-interest": "Conflict of interest",
  ethics: "Ethics approval",
  "data-availability": "Data availability",
  "other-declaration": "Additional information",
};
