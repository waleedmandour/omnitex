/**
 * Front-matter recovery (R8.3.2): title, authors, affiliations, author↔
 * affiliation links, abstract, keywords, article type, running title,
 * corresponding author. Word front matter is layout-driven, so every extracted
 * value carries confidence; unsure stays literal (P4). En/zh/ar heading words.
 */

import type { Affiliation, FrontMatter, ParagraphBlock, Person } from "../model/ir.js";
import { parsePerson, parsePersonList } from "./name-parser.js";
import { parseAffiliationLiteral } from "./countries.js";

const ABSTRACT_RES = [/^abstract\b/i, /^abstract[.:—-]/i, /^summary\b/i, /^摘要/, /^الملخص/, /^نبذة/];
const KEYWORDS_RES = [/^keywords?\b/i, /^key words\b/i, /^index terms?\b/i, /^关键词|^关键字/, /^الكلمات المفتاحية|^كلمات مفتاحية/];
const ARTICLE_TYPES: Array<{ re: RegExp; label: string }> = [
  { re: /^original\s+article\b/i, label: "Original Article" },
  { re: /^research\s+article\b/i, label: "Research Article" },
  { re: /^original\s+research\b/i, label: "Original Research" },
  { re: /^regular\s+paper\b/i, label: "Regular Paper" },
  { re: /^research\s+paper\b/i, label: "Research Paper" },
  { re: /^systematic\s+review\b/i, label: "Systematic Review" },
  { re: /^review\s+(article|paper)\b/i, label: "Review Article" },
  { re: /^mini\s?review\b/i, label: "Mini Review" },
  { re: /^case\s+report\b/i, label: "Case Report" },
  { re: /^case\s+study\b/i, label: "Case Study" },
  { re: /^short\s+(communication|paper)\b/i, label: "Short Communication" },
  { re: /^brief\s+report\b/i, label: "Brief Report" },
  { re: /^technical\s+note\b/i, label: "Technical Note" },
  { re: /^rapid\s+communication\b/i, label: "Rapid Communication" },
  { re: /^perspective\b/i, label: "Perspective" },
  { re: /^editorial\b/i, label: "Editorial" },
  { re: /^letter\b/i, label: "Letter" },
  { re: /^commentary\b/i, label: "Commentary" },
  { re: /^research\b/i, label: "Research" },
  { re: /^article\b/i, label: "Article" },
  { re: /^论著|研究论文/, label: "Original Article" },
  { re: /^综述/, label: "Review Article" },
  { re: /^病例报告/, label: "Case Report" },
  { re: /^مقال\s+بحثي|بحث أصلي/, label: "Original Article" },
  { re: /^مقال\s+مراجعة/, label: "Review Article" },
];
const RUNNING_TITLE_RE = /^(?:running\s+(?:title|head)|short\s+(?:title|running head))\s*[:：]\s*(.+)$/i;
const CORRESPONDING_RE = /^(?:correspondence|corresponding author|address correspondence)[:：\s]/i;
const EQUAL_RE = /contributed equally/i;
const ORG_HINT_RE =
  /\b(university|institute|department|college|center|centre|laborator|academy|hospital|school|faculty|company|corporation|agency|ministry|council|foundation|society|unit|division|program)\b/i;
const ORG_HINT_ZH_AR = /大学|学院|研究所|研究院|实验室|医院|公司|中心|جامعة|معهد|كلية|مستشفى|مركز|شركة|وزارة|هيئة/;

export interface FrontMatterScan {
  frontMatter: FrontMatter;
  /** Indices of the paragraphs consumed by the front matter. */
  consumedParaIndices: Set<number>;
  notes: string[];
}

export function extractFrontMatter(
  paras: Array<ParagraphBlock>,
  textOf: (p: ParagraphBlock) => string,
  opts: { firstHeadingParaIndex?: number | null } = {},
): FrontMatterScan {
  const notes: string[] = [];
  const consumed = new Set<number>();
  // Front matter lives before the first section heading (R8.3.2); scanning past
  // it would swallow captions, reference entries and declarations.
  const bound = opts.firstHeadingParaIndex ?? null;
  const beforeHeading = bound === null ? paras : paras.filter((p) => p.paraIndex < bound);
  const scanLimit = Math.min(beforeHeading.length, 40);
  const window = beforeHeading.slice(0, scanLimit);

  let title: string | null = null;
  let titleConfidence = 0;
  let articleType: string | null = null;
  let runningTitle: string | null = null;

  // --- title: explicit Title style wins, else the visually largest early para.
  let bestSizeIdx = -1;
  let bestSize = 0;
  for (let i = 0; i < window.length; i++) {
    const p = window[i]!;
    const t = textOf(p).trim();
    if (t === "" || t.length > 300) continue;
    if (p.styleId && /^(title|标题|عنوان)$/i.test(p.styleId)) {
      title = t;
      titleConfidence = 0.95;
      consumed.add(p.paraIndex);
      break;
    }
    if ((p.maxFontHalfPoints ?? 0) > bestSize) {
      bestSize = p.maxFontHalfPoints ?? 0;
      bestSizeIdx = i;
    }
  }
  if (title === null && bestSizeIdx >= 0 && bestSize >= 24) {
    const p = window[bestSizeIdx]!;
    const t = textOf(p).trim();
    // avoid grabbing an author line or the article type
    if (!looksLikeAuthors(t) && !ORG_HINT_RE.test(t) && !ORG_HINT_ZH_AR.test(t)) {
      title = t;
      titleConfidence = 0.75;
      consumed.add(p.paraIndex);
    } else {
      notes.push("front-matter: largest early paragraph looked like an author/affiliation line; title not confirmed");
    }
  }

  // --- article type / running title / keywords / abstract markers in the window
  const authorParas: ParagraphBlock[] = [];
  const affiliationParas: ParagraphBlock[] = [];
  let abstractStart: number | null = null;
  let keywords: string[] = [];

  for (const p of window) {
    const t = textOf(p).trim();
    if (t === "") continue;
    if (title !== null && p.paraIndex === consumedParaIndex(consumed, title, window, textOf)) {
      continue;
    }
    if (!articleType) {
      for (const { re, label } of ARTICLE_TYPES) {
        if (re.test(t)) {
          articleType = label;
          consumed.add(p.paraIndex);
          break;
        }
      }
    }
    const rt = t.match(RUNNING_TITLE_RE);
    if (rt && !runningTitle) {
      runningTitle = rt[1]!.trim();
      consumed.add(p.paraIndex);
      continue;
    }
    if (ABSTRACT_RES.some((re) => re.test(t))) {
      if (t.length < 80 && abstractStart === null) {
        abstractStart = p.paraIndex;
        consumed.add(p.paraIndex);
        continue;
      }
    }
    if (KEYWORDS_RES.some((re) => re.test(t))) {
      keywords = parseKeywords(t);
      consumed.add(p.paraIndex);
      continue;
    }
    if (isAbstractBody(p, t, abstractStart, textOf, window)) continue;
    if (looksLikeAuthors(t) && !ORG_HINT_RE.test(t) && !ORG_HINT_ZH_AR.test(t)) {
      authorParas.push(p);
      continue;
    }
    const addressLike = /\d/.test(t) && t.length < 250 && (t.match(/[,，;；]/g)?.length ?? 0) >= 1;
    if (ORG_HINT_RE.test(t) || ORG_HINT_ZH_AR.test(t) || addressLike) {
      affiliationParas.push(p);
      continue;
    }
  }

  // --- authors
  const authors: Person[] = [];
  for (const p of authorParas) {
    const t = textOf(p).trim();
    const people = parsePersonList(t, 0.7);
    authors.push(...people);
    consumed.add(p.paraIndex);
  }

  // --- affiliations (may also come from footnote-area lines later; caller merges)
  const affiliations: Affiliation[] = [];
  for (const p of affiliationParas) {
    const t = textOf(p).trim();
    if (t.length > 400) continue;
    affiliations.push(parseAffiliationLiteral(t));
    consumed.add(p.paraIndex);
  }

  // --- author↔affiliation links: superscript digits in the author paragraph text
  const authorAffiliations: number[][] = authors.map(() => []);
  if (affiliations.length > 0) {
    let authorIdx = 0;
    for (const p of authorParas) {
      const t = textOf(p);
      const marks = t.match(/(?<=\p{L}|[)])\s*([*†‡§¶]|\d{1,2})(?=\s|\p{L}|$)/gu) ?? [];
      const names = parsePersonList(t, 0.7);
      for (let k = 0; k < names.length; k++) {
        const mark = marks[k];
        const affIdx = mark ? markToAffiliation(mark, affiliations) : null;
        if (affIdx !== null && authorIdx + k < authorAffiliations.length) {
          authorAffiliations[authorIdx + k]!.push(affIdx);
        } else if (affiliations.length === 1 && authorIdx + k < authorAffiliations.length) {
          authorAffiliations[authorIdx + k]!.push(0);
        }
      }
      authorIdx += names.length;
    }
    // no marks at all: everyone shares the first affiliation
    if (authorAffiliations.every((a) => a.length === 0)) {
      for (const a of authorAffiliations) a.push(0);
    }
  }

  const abstract = abstractBody(window, textOf, abstractStart);

  return {
    frontMatter: {
      title,
      subtitle: null,
      authors,
      affiliations,
      authorAffiliations,
      abstract,
      keywords,
      articleType,
      runningTitle,
      extraSections: [],
      confidence: titleConfidence,
      origin: "rule",
    },
    consumedParaIndices: consumed,
    notes,
  };
}

function consumedParaIndex(
  consumed: Set<number>,
  _title: string,
  window: ParagraphBlock[],
  textOf: (p: ParagraphBlock) => string,
): number {
  void consumed;
  void _title;
  for (const p of window) if (consumed.has(p.paraIndex) && textOf(p).trim() !== "") return p.paraIndex;
  return -1;
}

function looksLikeAuthors(t: string): boolean {
  if (t.length > 250 || t.length < 4) return false;
  if (/\.$/.test(t) && !/etc\.$/.test(t)) return false;
  const words = t.split(/\s+/);
  if (words.length > 14) return false;
  // mostly capitalized tokens, few digits
  const caps = words.filter((w) => /^[\p{Lu}\p{Lt}]/u.test(w)).length;
  return caps >= Math.max(2, Math.ceil(words.length * 0.6));
}

function parseKeywords(t: string): string[] {
  const stripped = t.replace(/^(?:keywords?|key words|index terms|关键词|关键字|الكلمات المفتاحية|كلمات مفتاحية)\s*[:：]?\s*/i, "");
  return stripped
    .split(/\s*[;·]\s*|\s*,\s*/)
    .map((s) => s.replace(/^[.\s]+|[.\s]+$/g, ""))
    .filter((s) => s.length > 1)
    .slice(0, 12);
}

function isAbstractBody(
  p: ParagraphBlock,
  t: string,
  abstractStart: number | null,
  _textOf: (p: ParagraphBlock) => string,
  _window: ParagraphBlock[],
): boolean {
  void p;
  void t;
  void abstractStart;
  void _textOf;
  void _window;
  return false;
}

function abstractBody(
  window: ParagraphBlock[],
  textOf: (p: ParagraphBlock) => string,
  abstractStart: number | null,
): string | null {
  if (abstractStart === null) return null;
  const chunks: string[] = [];
  for (const p of window) {
    if (p.paraIndex <= abstractStart) continue;
    const t = textOf(p).trim();
    if (t === "") continue;
    // stop at keywords or a heading-ish line
    if (KEYWORDS_RES.some((re) => re.test(t))) break;
    chunks.push(t);
    if (chunks.join(" ").length > 3500) break;
    // single-paragraph abstracts usually end after the first block
    if (chunks.length >= 1 && abstractIsLongEnough(chunks.join(" "))) break;
  }
  const joined = chunks.join("\n").trim();
  return joined === "" ? null : joined;
}

function abstractIsLongEnough(s: string): boolean {
  return s.length > 220 && /[.!?。！؟]$/.test(s.trim());
}

function markToAffiliation(mark: string, affiliations: Affiliation[]): number | null {
  const n = Number(mark);
  if (Number.isInteger(n) && n >= 1 && n <= affiliations.length) return n - 1;
  return null;
}

/** Merge corresponding-author and equal-contribution evidence from full text lines. */
export function applyCorrespondenceEvidence(
  frontMatter: FrontMatter,
  lines: Array<{ text: string; paraIndex: number }>,
): { correspondingEmail: string | null; equalAuthors: number[] } {
  let correspondingEmail: string | null = null;
  const equalAuthors: number[] = [];
  for (const line of lines) {
    const cm = line.text.match(CORRESPONDING_RE);
    if (cm && !correspondingEmail) {
      const email = line.text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
      if (email) correspondingEmail = email[0].toLowerCase();
      const namePart = line.text.replace(CORRESPONDING_RE, "").trim();
      if (!email && namePart) {
        const p = parsePerson(namePart, 0.5);
        const idx = frontMatter.authors.findIndex(
          (a) => a.family && p.family && a.family.toLowerCase() === p.family.toLowerCase(),
        );
        if (idx >= 0) frontMatter.authors[idx]!.corresponding = true;
      }
    }
    if (emailOf(line.text) && cm) {
      correspondingEmail ??= emailOf(line.text);
    }
    if (EQUAL_RE.test(line.text)) {
      // mark the first two listed authors (convention) — flagged low confidence
      frontMatter.authors.slice(0, 2).forEach((a, i) => {
        a.equalContribution = true;
        if (i >= 0 && !equalAuthors.includes(i)) equalAuthors.push(i);
      });
    }
    const star = line.text.match(/^\*?\s*([A-Z][\p{L}'’.-]+(?:\s[\p{L}'’.-]+)?)[*]\s*$/u);
    if (star) {
      const idx = frontMatter.authors.findIndex(
        (a) => a.family && star[1]!.toLowerCase().includes(a.family.toLowerCase()),
      );
      if (idx >= 0) frontMatter.authors[idx]!.corresponding = true;
    }
  }
  return { correspondingEmail, equalAuthors };
}

function emailOf(t: string): string | null {
  const m = t.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  return m ? m[0].toLowerCase() : null;
}
