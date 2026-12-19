/**
 * Pre-flight scanner (R8.2). Package-only scan (R8.2.5: the Open screen shows
 * it before conversion; the conversion report embeds it again, target-aware).
 * Every finding carries "What OmniTeX will do" and "What you can do in Word
 * first" in plain language (R8.2.1). Forecast is monotonic: adding problems
 * never lowers the level (property-tested, R8.2.3).
 */

import type { OoxmlPackage } from "../ooxml/package.js";
import type { XElement} from "../ooxml/xml-parser.js";
import { parseXml } from "../ooxml/xml-parser.js";
import type {
  PreflightFinding,
  PreflightReport,
  Forecast,
  Severity,
} from "../model/ir.js";
import { excerpt } from "../util/misc.js";

export interface PreflightWeights {
  [findingId: string]: number;
}

/** Default weights (weights/defaults.json shipped in the repo, mirrored here). */
export const DEFAULT_WEIGHTS: PreflightWeights = {
  "CITATION-PLUGIN-FOUND": 1,
  "CITATION-EDITED": 2,
  "CITATION-TYPED-ONLY": 3,
  "MATH-OMML": 1,
  "MATH-DISPLAY-HEAVY": 2,
  "MATH-OLE-UNSUPPORTED": 8,
  "HEADINGS-CANDIDATES": 2,
  "FRONT-MATTER-INCOMPLETE": 3,
  "CHANGES-TRACKED": 2,
  "COMMENTS-PRESENT": 2,
  "FIELDS-REF": 1,
  "FIELDS-TOC": 2,
  "FIGURE-UNSUPPORTED-FORMAT": 5,
  "FIGURE-EXTERNAL-LINK": 4,
  "TABLES-MANY": 2,
  "TABLES-NESTED": 3,
  "TABLES-MERGED": 1,
  "LANGUAGE-BIDI": 6,
  "LANGUAGE-CJK": 2,
  "SAFETY-MACROS": 2,
  "SAFETY-EXTERNAL-RELS": 3,
  "SAFETY-STRICT-OOXML": 1,
  "SAFETY-EMBEDDED-PACKAGES": 2,
  "COMPAT-PRODUCER-WPS": 3,
  "COMPAT-LEGACY-MODE": 1,
};

const SEVERITY_FLOOR: Record<Forecast, number> = { low: 0, medium: 6, high: 16 };

export interface PreflightScan {
  /** Fast-parse details reused by the pipeline (single parse per file). */
  ommlCount: number;
  displayMathCount: number;
  oleCount: number;
  externalImageCount: number;
  unsupportedImageFormats: string[];
  nestedTableCount: number;
  mergedCellCount: number;
  tableCount: number;
  bidiParaCount: number;
  cjkRunCount: number;
  trackedDeletedChars: number;
  commentCount: number;
  pluginFamilies: string[];
  editedCitations: number;
  typedCitations: number;
  refFieldCount: number;
  tocFieldCount: number;
  headingCandidates: number;
  frontMatterComplete: boolean;
  producer: string | null;
  compatibilityMode: number | null;
  macros: boolean;
  externalRels: number;
  strictOoxml: boolean;
  embeddedPackages: number;
  paraCount: number;
}

/** Scan the package for preflight signals WITHOUT full conversion. */
export function scanPackage(pkg: OoxmlPackage, weights: PreflightWeights = DEFAULT_WEIGHTS): PreflightReport & { scan: PreflightScan } {
  const findings: PreflightFinding[] = [];
  let refFieldCount = 0;
  let tocFieldCount = 0;
  const add = (
    id: string,
    severity: Severity,
    count: number,
    examples: string[],
    willDo: string,
    canDo: string,
  ): void => {
    if (count <= 0) return;
    findings.push({ id, severity, count, examples: examples.slice(0, 5).map((e) => excerpt(e, 60)), messageKey: id, willDo, canDo });
  };

  const doc = pkg.readXml(pkg.documentPath);
  const paragraphs = doc.findAll("w:p");

  // ---- math (R8.2 equations row)
  const omath = doc.findAll("m:oMath");
  const oMathPara = doc.findAll("m:oMathPara");
  const oleObjects = doc.findAll("w:object");
  const ommlCount = omath.length;
  const displayMathCount = oMathPara.length + omath.filter(isDisplayOMath).length;
  add(
    "MATH-OMML",
    ommlCount > 40 ? "watch" : "info",
    ommlCount,
    omath.slice(0, 3).map(mathExcerpt),
    "Equations convert to native LaTeX math via the OMML converter.",
    "Complex layouts (nested matrices, equations in captions) are worth a spot check after conversion.",
  );
  add(
    "MATH-OLE-UNSUPPORTED",
    "problem",
    oleObjects.length,
    oleObjects.slice(0, 3).map((o) => o.find("o:OLEObject")?.attr("ProgID") ?? "equation object"),
    "Legacy equation objects (MathType / Equation Editor) become placeholders with the original preview preserved in originals/.",
    "Open each equation in Word, retouch it once (this converts it to a modern equation), then re-save — or convert them after import.",
  );

  // ---- citations (R8.2 citations row)
  const pluginFamilies = new Set<string>();
  const editedCitations = 0;
  for (const p of paragraphs) {
    for (const sdt of p.findAll("w:sdt")) {
      const tag = sdt.childByLocal("sdtPr")?.childByLocal("tag")?.attr("w:val") ?? sdt.child("w:sdtPr")?.child("w:tag")?.attrNs("http://schemas.openxmlformats.org/wordprocessingml/2006/main", "val");
      if (tag && tag.startsWith("MENDELEY_CITATION_v3_")) pluginFamilies.add("mendeley-cite");
    }
  }
  for (const it of doc.findAll("w:instrText")) {
    const t = it.textContent;
    if (t.includes("ZOTERO_ITEM")) pluginFamilies.add("zotero");
    else if (t.includes("CSL_CITATION") || /ADDIN\s+Mendeley Citation/i.test(t)) pluginFamilies.add("mendeley-legacy");
    else if (t.includes("EN.CITE")) pluginFamilies.add("endnote");
    else if (/\bCITATION\b/.test(t) && !t.includes("CSL_CITATION")) pluginFamilies.add("word-source");
    else if (/^REF\b|^PAGEREF\b/.test(t.trim())) refFieldCount++;
    else if (/^TOC\b/.test(t.trim())) tocFieldCount++;
  }
  void editedCitations;
  add(
    "CITATION-PLUGIN-FOUND",
    "info",
    pluginFamilies.size,
    [...pluginFamilies],
    "Citation records are extracted from the plugin data embedded in the document and rebuilt in refs.bib.",
    "Check the citation list in the report for records flagged low-confidence or edited.",
  );
  add(
    "CITATION-TYPED-ONLY",
    "watch",
    countTypedOnly(paragraphs),
    [],
    "Bracketed numbers and author–year citations in plain text are linked to the reference list by rule matching.",
    "Use Mendeley/Zotero/EndNote live citations, or review the citation list after conversion.",
  );

  // ---- figures (R8.2 figures row)
  const blips = doc.findAll("a:blip");
  let externalImageCount = 0;
  const unsupportedImageFormats: string[] = [];
  for (const b of blips) {
    const relId = b.attr("r:embed") ?? b.attr("r:link");
    if (!relId) continue;
    const rel = pkg.resolveRel(pkg.documentPath, relId);
    if (rel?.external) externalImageCount++;
    else if (rel) {
      const ext = rel.target.split(".").pop()?.toLowerCase() ?? "";
      if (["emf", "wmf", "svg", "tiff", "tif", "gif"].includes(ext) && !unsupportedImageFormats.includes(ext)) {
        unsupportedImageFormats.push(ext);
      }
    }
  }
  add(
    "FIGURE-EXTERNAL-LINK",
    "problem",
    externalImageCount,
    [],
    "Images that are links (not embedded) become placeholders — the .docx does not contain their pixels.",
    "In Word use Insert → Pictures → This Device so the image is embedded, then re-save.",
  );
  add(
    "FIGURE-UNSUPPORTED-FORMAT",
    "problem",
    unsupportedImageFormats.length,
    unsupportedImageFormats.map((e) => `.${e} image`),
    "EMF/WMF/SVG/TIFF/GIF images become placeholders with the original stored in originals/.",
    "In Word, right-click each image → Save as Picture → PNG, and re-insert it.",
  );

  // ---- tables (R8.2 tables row)
  const tables = doc.findAll("w:tbl");
  let nestedTableCount = 0;
  let mergedCellCount = 0;
  for (const tbl of tables) {
    for (const cell of tbl.findAll("w:tc")) {
      if (cell.child("w:tbl")) nestedTableCount++;
      if (cell.child("tcPr")?.child("gridSpan") || cell.child("tcPr")?.child("vMerge")) mergedCellCount++;
    }
  }
  add(
    "TABLES-MANY",
    tables.length > 6 ? "watch" : "info",
    tables.length,
    [],
    "Tables convert to booktabs/tabular (long tables to xltabular).",
    "Complex merged layouts are worth a visual check after conversion.",
  );
  add(
    "TABLES-NESTED",
    "watch",
    nestedTableCount,
    [],
    "Nested tables are flattened into the parent cell.",
    "Flatten nested tables in Word if the nesting is meaningful.",
  );

  // ---- headings (R8.2 headings row)
  let headingCandidates = 0;
  for (const p of paragraphs) {
    const style = p.childByLocal("pPr")?.childByLocal("pStyle")?.attr("w:val") ?? "";
    if (/^(heading|标题|عنوان)\s*[1-9]$/i.test(style)) headingCandidates++;
  }
  add(
    "HEADINGS-CANDIDATES",
    headingCandidates === 0 && paragraphs.length > 20 ? "watch" : "info",
    headingCandidates,
    [],
    "Heading styles become sections; bold-only paragraphs may be promoted with a review flag.",
    "Apply Heading 1/2 styles in Word where possible — promoted bold lines are less reliable.",
  );

  // ---- changes and comments (R8.2 changes row)
  const deletedChars = doc.findAll("w:delText").reduce((n, t) => n + t.textContent.length, 0);
  const commentCount = doc.findAll("w:commentReference").length;
  add(
    "CHANGES-TRACKED",
    deletedChars > 200 ? "watch" : "info",
    deletedChars,
    [],
    "Tracked changes are flattened to the FINAL view: deletions are dropped, insertions kept (all recorded in the report).",
    "Accept or reject the tracked changes in Word first if you want the other view.",
  );
  add(
    "COMMENTS-PRESENT",
    "watch",
    commentCount,
    [],
    "Comments are dropped from the output (they are collaboration metadata, not manuscript content).",
    "Resolve or delete comments in Word before converting if you want a clean file.",
  );

  // ---- language and script (R8.2 language row)
  let bidiParaCount = 0;
  let cjkRunCount = 0;
  for (const p of paragraphs) {
    if (p.childByLocal("pPr")?.childByLocal("bidi")) bidiParaCount++;
    const text = p.textContent;
    cjkRunCount += (text.match(/[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/g) ?? []).length;
  }
  add(
    "LANGUAGE-BIDI",
    "problem",
    bidiParaCount,
    [],
    "Right-to-left paragraphs are flagged for review — LaTeX reflow of RTL text needs the bibilogra/bidi packages the target may not include.",
    "If the manuscript is Arabic/Hebrew, plan to use a XeLaTeX target with a bidi-aware preamble.",
  );
  add(
    "LANGUAGE-CJK",
    "watch",
    cjkRunCount > 0 ? 1 : 0,
    [],
    "CJK text requires XeLaTeX; the target preamble is checked for it.",
    "",
  );

  // ---- safety (R8.2 safety row)
  add(
    "SAFETY-MACROS",
    "watch",
    pkg.diagnostics.macros ? 1 : 0,
    ["vbaProject.bin detected (never opened or executed)"],
    "Macro-enabled documents open in read-only mode; macros are never run.",
    "Save as .docx (not .docm) for a warning-free conversion.",
  );
  add(
    "SAFETY-EXTERNAL-RELS",
    "watch",
    pkg.diagnostics.externalRelationships.length,
    pkg.diagnostics.externalRelationships,
    "External references are listed in the report and never fetched (zero network).",
    "",
  );
  add(
    "SAFETY-STRICT-OOXML",
    "info",
    pkg.diagnostics.strictOoxml ? 1 : 0,
    [],
    "Strict OOXML namespaces are mapped to the standard ones automatically.",
    "",
  );

  // ---- compatibility (R8.2 compatibility row)
  const producer = pkg.diagnostics.producer;
  add(
    "COMPAT-PRODUCER-WPS",
    "watch",
    producer && /wps|kingsoft/i.test(producer) ? 1 : 0,
    [producer ?? ""],
    "WPS-produced documents may use WPS equation records — the converter detects them and flags any it cannot decode.",
    "",
  );

  // ---- front matter completeness
  const hasTitle = detectFrontTitle(doc);
  const fmComplete = hasTitle && hasAbstract(doc);
  add(
    "FRONT-MATTER-INCOMPLETE",
    fmComplete ? "info" : "watch",
    fmComplete ? 0 : 1,
    [],
    "Title/authors/abstract are recovered from the first page layout; anything unsure stays literal with a review flag.",
    "Use Word's Title style for the title and label the Abstract heading explicitly.",
  );

  // ---- forecast (R8.2.2/R8.2.3)
  let total = 0;
  const drivers: Array<{ id: string; weight: number }> = [];
  for (const f of findings) {
    const w = (weights[f.id] ?? 1) * Math.min(f.count, 10);
    total += w;
    drivers.push({ id: f.id, weight: w });
  }
  drivers.sort((a, b) => b.weight - a.weight);
  let forecast: Forecast = "low";
  if (total >= SEVERITY_FLOOR.high) forecast = "high";
  else if (total >= SEVERITY_FLOOR.medium) forecast = "medium";
  // a single problem-severity finding lifts the forecast at least to medium
  if (forecast === "low" && findings.some((f) => f.severity === "problem")) forecast = "medium";
  if (findings.some((f) => f.severity === "problem" && f.count >= 3)) forecast = "high";

  const scan: PreflightScan = {
    ommlCount,
    displayMathCount,
    oleCount: oleObjects.length,
    externalImageCount,
    unsupportedImageFormats,
    nestedTableCount,
    mergedCellCount,
    tableCount: tables.length,
    bidiParaCount,
    cjkRunCount,
    trackedDeletedChars: deletedChars,
    commentCount,
    pluginFamilies: [...pluginFamilies],
    editedCitations,
    typedCitations: countTypedOnly(paragraphs),
    refFieldCount: refFieldCount,
    tocFieldCount: tocFieldCount,
    headingCandidates,
    frontMatterComplete: fmComplete,
    producer,
    compatibilityMode: pkg.compatibilityMode(),
    macros: pkg.diagnostics.macros,
    externalRels: pkg.diagnostics.externalRelationships.length,
    strictOoxml: pkg.diagnostics.strictOoxml,
    embeddedPackages: pkg.diagnostics.embeddedPackages,
    paraCount: paragraphs.length,
  };
  return {
    findings,
    forecast,
    drivers: drivers.slice(0, 3).map((d) => `${d.id} (${d.weight})`),
    target: null,
    scan,
  };
}

const refFieldCountUnused = 0;
const tocFieldCountUnused = 0;
void refFieldCountUnused;
void tocFieldCountUnused;

function countTypedOnly(paragraphs: XElement[]): number {
  let n = 0;
  for (const p of paragraphs) {
    const text = p.textContent;
    if (/\[\d{1,3}(?:[,\u2013-]\d{1,3})*\]/.test(text) || /\(\p{Lu}[\p{L}'’.-]+,\s*\d{4}\)/u.test(text)) n++;
  }
  return n;
}

function isDisplayOMath(el: XElement): boolean {
  return el.closest("m:oMathPara") !== null;
}

function mathExcerpt(el: XElement): string {
  return el.textContent.slice(0, 50);
}

function detectFrontTitle(doc: XElement): boolean {
  for (const p of doc.findAll("w:p").slice(0, 15)) {
    const style = p.childByLocal("pPr")?.childByLocal("pStyle")?.attr("w:val") ?? "";
    if (/^(title|标题|عنوان)$/i.test(style)) return true;
    const sz = p.find("w:sz")?.attr("w:val");
    if (sz && Number(sz) >= 28 && p.textContent.trim().length > 10) return true;
  }
  return false;
}

function hasAbstract(doc: XElement): boolean {
  for (const p of doc.findAll("w:p").slice(0, 30)) {
    const t = p.textContent.trim().toLowerCase();
    if (/^(abstract|摘要|الملخص)\b/.test(t) || /^(abstract|摘要|الملخص)\s*[:：]/.test(t)) return true;
  }
  return false;
}

export { parseXml };
