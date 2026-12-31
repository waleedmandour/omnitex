/**
 * Export (R8.11): figure processing + the reproducible project ZIP.
 *
 * Reproducibility contract (R8.11.2/R8.11.3): the same .docx produces
 * byte-identical ZIPs — entries sorted by UTF-8 bytes, timestamps fixed to
 * 1980-01-01, permissions 0644, one pinned compressor, canonical JSON (sorted
 * keys), no wall-clock content anywhere in the payload.
 */

import { deflateSync } from "node:zlib";
import type { Manuscript, Ledger, PreflightReport, RefItem } from "../core/model/ir.js";
import type { TargetManifest } from "../core/targets/targets.js";
import type { LintFinding } from "../core/targets/lint.js";
import type { RenderResult } from "../core/render/renderer.js";
import type { ZipInput } from "../core/ooxml/zip.js";
import { buildZip } from "../core/ooxml/zip.js";
import { stripPngMetadata, stripJpegMetadata, bmpToPng, imageFormatOf } from "../core/images/images.js";
import { emitRefsBib } from "../core/citations/bib.js";
import { sha256HexSync, stableStringify } from "../core/util/misc.js";
import { wrapLatex } from "../core/render/escape.js";

export const TOOL_VERSION = "0.1.0";

export interface FigureOutput {
  figureId: string;
  outName: string;
  ext: string;
  bytes: Uint8Array;
  originalExt: string;
  originalBytes: Uint8Array | null;
}

/** Process figure bytes: strip metadata, convert BMP→PNG, keep originals (R8.6.3). */
export function processFigures(ms: Manuscript): Map<string, FigureOutput> {
  const out = new Map<string, FigureOutput>();
  for (const fig of ms.figures) {
    if (!fig.outputName) continue;
    if (!fig.bytes || fig.bytes.length === 0) continue;
    const fmt = imageFormatOf(fig.ext, fig.bytes);
    let bytes = fig.bytes;
    let ext = fmt === "jpeg" ? "jpg" : fmt;
    if (fmt === "png") {
      bytes = stripPngMetadata(fig.bytes);
      ext = "png";
    } else if (fmt === "jpeg") {
      bytes = stripJpegMetadata(fig.bytes);
      ext = "jpg";
    } else if (fmt === "bmp") {
      const converted = bmpToPng(fig.bytes, (d) => deflateSync(d, { level: 6 }));
      if (converted) {
        bytes = converted;
        ext = "png";
      }
    } else if (fmt === "gif" || fmt === "tiff") {
      // keep original bytes; the figure is flagged placeholder upstream
      ext = fmt === "tiff" ? "tif" : "gif";
    } else {
      ext = fig.ext || "bin";
    }
    out.set(fig.figureId, {
      figureId: fig.figureId,
      outName: fig.outputName,
      ext,
      bytes,
      originalExt: fig.ext,
      originalBytes: ext !== fig.ext.toLowerCase() ? fig.bytes : null,
    });
  }
  return out;
}

export interface ProjectInput {
  manuscript: Manuscript;
  target: TargetManifest;
  render: RenderResult;
  lint: LintFinding[];
  ledger: Ledger;
  preflight: PreflightReport;
  nearDuplicates: Array<{ a: string; b: string; reason: string }>;
  /** Input file metadata for the lock file (sha256 of the source bytes). */
  source: { name: string; sha256: string; sizeBytes: number };
  /** inputName without extension, used for README text. */
  sourceBaseName: string;
  /** Generic-article render of the same manuscript for bring-your-own targets
   *  (main.tex references a class OmniTeX does not bundle — licensing). The
   *  preview compiles standalone until the author imports the class file. */
  previewMainTex?: string;
  /** User-template files copied verbatim into template/ with hashes recorded
   *  in the lock file (Phase 4 item 27). */
  templateFiles?: Array<{ name: string; sha256: string; bytes: Uint8Array }>;
}

export interface ProjectResult {
  files: ZipInput[];
  report: ConversionReport;
}

export interface ConversionReport {
  tool: { name: string; version: string };
  source: { name: string; sha256: string; sizeBytes: number };
  target: { id: string; name: string; engine: string; documentclass: string };
  stats: {
    paragraphs: number;
    headings: number;
    tables: number;
    figures: number;
    displayMath: number;
    inlineMath: number;
    citationItems: number;
    citationOccurrences: number;
    footnotes: number;
    placeholders: number;
    droppedRows: number;
  };
  preflight: PreflightReport;
  ledger: ReturnType<Ledger["toJson"]>;
  citations: Array<{ key: string; family: string; entryType: string; confidence: number; edited: boolean; uncited: boolean; title: string | null }>;
  nearDuplicates: Array<{ a: string; b: string; reason: string }>;
  lint: LintFinding[];
  placeholders: Array<{ what: string; why: string; where: string; toFix: string }>;
  notes: string[];
}

/** Build every file of the export project (R8.11). */
export function buildProject(input: ProjectInput): ProjectResult {
  const { manuscript: ms, target, render, lint, ledger, preflight } = input;
  void lint;
  void ledger;
  void preflight;
  const figures = processFigures(ms);

  const files: ZipInput[] = [];
  const enc = new TextEncoder();
  const text = (s: string): Uint8Array => enc.encode(s);

  // ---- main.tex
  files.push({ name: "main.tex", data: text(render.mainTex) });

  // ---- preview-main.tex for bring-your-own class targets (sn-jnl, interact, …)
  if (input.previewMainTex) {
    files.push({ name: "preview-main.tex", data: text(input.previewMainTex) });
  }

  // ---- refs.bib (R8.4.7)
  const citedItems: RefItem[] = ms.items;
  if (citedItems.length > 0) {
    files.push({ name: "refs.bib", data: text(emitRefsBib(citedItems)) });
  }

  // ---- figures/ + originals/
  for (const [, f] of figures) {
    files.push({ name: `figures/${f.outName}.${f.ext}`, data: f.bytes });
    if (f.originalBytes) {
      files.push({ name: `originals/${f.outName}-original.${f.originalExt}`, data: f.originalBytes });
    }
  }
  for (const fig of ms.figures) {
    if (fig.bytes && fig.bytes.length > 0 && fig.placeholder && fig.outputName) {
      files.push({ name: `originals/${fig.outputName}-original.${fig.ext || "bin"}`, data: fig.bytes });
    }
  }

  // ---- user template files (Phase 4 item 27): hashes recorded in the lock
  // file. .cls/.bst land in the project ROOT (LaTeX does not search project
  // subdirs — the export must compile with the imported class present);
  // everything else (samples, docs, support files) goes under template/.
  if (input.templateFiles) {
    for (const f of input.templateFiles) {
      const base = f.name.split("/").pop() ?? f.name;
      const atRoot = /\.(cls|bst)$/i.test(base);
      files.push({ name: atRoot ? base : `template/${base}`, data: f.bytes });
    }
  }

  // ---- latexmkrc (engine per manifest)
  files.push({ name: "latexmkrc", data: text(latexmkrc(target)) });

  // ---- lock file (P6)
  const lock = buildLockFile(input, figures);
  files.push({ name: "omnitex.lock.json", data: text(stableStringify(lock) + "\n") });

  // ---- conversion report (R8.11.4)
  const report = buildReport(input, figures);
  files.push({ name: "conversion-report.json", data: text(stableStringify(report) + "\n") });
  files.push({ name: "conversion-report.html", data: text(reportHtml(report)) });

  // ---- README_FIRST.txt (en / zh / ar)
  files.push({ name: "README_FIRST.txt", data: text(readmeFirst(input.sourceBaseName, target, report)) });

  // ---- template manifest snapshot (transparency about the class licence)
  files.push({ name: "target-manifest.json", data: text(stableStringify(target) + "\n") });

  return { files, report };
}

function latexmkrc(target: TargetManifest): string {
  const engine = target.engine === "xelatex" ? "-xelatex" : "-pdf";
  return [
    "# Generated by OmniTeX — see README_FIRST.txt",
    `$pdf_mode = 1; # latexmk -r picks the engine below via perl pattern`,
    `$pdflatex = "${engine === "-pdf" ? "pdflatex %O -interaction=nonstopmode -synctex=1 %S" : "xelatex %O -interaction=nonstopmode -synctex=1 %S"}";`,
    engine === "-xelatex" ? `$xelatex = "xelatex %O -interaction=nonstopmode -synctex=1 %S";` : "",
    "$bibtex_use = 2;",
    "$clean_ext = 'synctex.gz acn acr alg bbl bbl-run bcf blg fdb_latexmk fls gls glsdefs idx ind lof lot mw run.xml';",
    "1;",
  ]
    .filter((l) => l !== "")
    .join("\n") + "\n";
}

function buildLockFile(input: ProjectInput, figures: Map<string, FigureOutput>): Record<string, unknown> {
  const keyById: Record<string, string> = {};
  for (const item of input.manuscript.items) {
    keyById[item.id] = item.key;
  }
  return {
    format: 1,
    tool: { name: "omnitex", version: TOOL_VERSION },
    input: {
      name: input.source.name,
      sha256: input.source.sha256,
      sizeBytes: input.source.sizeBytes,
    },
    target: input.target.id,
    ...(input.templateFiles ? { template: { files: input.templateFiles.map((f) => ({ name: f.name, sha256: f.sha256 })) } } : {}),
    citeKeys: keyById,
    figures: [...figures.values()].map((f) => ({ id: f.figureId, file: `figures/${f.outName}.${f.ext}` })),
  };
}

function buildReport(input: ProjectInput, figures: Map<string, FigureOutput>): ConversionReport {
  const ms = input.manuscript;
  const body = ms.body;
  const placeholders = collectPlaceholders(input, figures);
  return {
    tool: { name: "omnitex", version: TOOL_VERSION },
    source: input.source,
    target: {
      id: input.target.id,
      name: input.target.name,
      engine: input.target.engine,
      documentclass: input.target.documentclass,
    },
    stats: {
      paragraphs: body.filter((b) => b.kind === "para").length,
      headings: body.filter((b) => b.kind === "heading").length,
      tables: body.filter((b) => b.kind === "table").length,
      figures: ms.figures.length,
      displayMath: countDisplayMath(body),
      inlineMath: countInlineMath(body),
      citationItems: ms.items.length,
      citationOccurrences: ms.occurrences.length,
      footnotes: ms.footnotes.length,
      placeholders: placeholders.length,
      droppedRows: ms.journalAdministrativeDropped.length,
    },
    preflight: input.preflight,
    ledger: input.ledger.toJson(),
    citations: ms.items.map((i) => ({
      key: i.key,
      family: i.family,
      entryType: i.entryType,
      confidence: i.confidence,
      edited: i.editedCitation,
      uncited: i.uncited,
      title: i.fields.title,
    })),
    nearDuplicates: input.nearDuplicates,
    lint: input.lint,
    placeholders,
    notes: [
      "Zero network was used: no lookups, no AI calls, no telemetry.",
      "Every placeholder below is marked [[…]] in main.tex; search for [[ to find them.",
      "Cite keys are stored in omnitex.lock.json and are stable across re-exports.",
    ],
  };
}

function collectPlaceholders(input: ProjectInput, figures: Map<string, FigureOutput>): ConversionReport["placeholders"] {
  const out: ConversionReport["placeholders"] = [];
  for (const fig of input.manuscript.figures) {
    if (!fig.placeholder) continue;
    out.push({
      what: `Figure ${fig.outputName ?? fig.figureId} (${fig.ext || "unknown format"})`,
      why: fig.placeholderReason ?? "the image could not be converted automatically",
      where: `nearest paragraph #${paraOfFigure(input.manuscript, fig.figureId)}`,
      toFix: "re-insert the image as PNG/JPG in Word and convert again, or drop the file into figures/ manually",
    });
  }
  void figures;
  for (const entry of input.ledger.all) {
    if (entry.kind === "placeholder" && entry.area === "math") {
      out.push({
        what: "Legacy equation object (OLE)",
        why: entry.message,
        where: `nearest paragraph #${entry.location.paraIndex ?? "?"}${entry.location.nearestHeading ? ` (after "${entry.location.nearestHeading}")` : ""}`,
        toFix: "retouch the equation once in Word so it becomes a modern equation, then convert again",
      });
    }
  }
  return out;
}

function paraOfFigure(ms: Manuscript, figureId: string): number | null {
  for (const b of ms.body) {
    if (b.kind === "para") {
      for (const r of b.runs) {
        if (r.kind === "image" && r.figureId === figureId) return b.paraIndex;
        if (r.kind === "math" && r.placeholder && r.originalId === figureId) return b.paraIndex;
      }
    }
  }
  return null;
}

function countDisplayMath(body: Manuscript["body"]): number {
  let n = 0;
  for (const b of body) {
    if (b.kind === "para" && b.runs.some((r) => r.kind === "math" && (r.display || r.placeholder))) n++;
  }
  return n;
}

function countInlineMath(body: Manuscript["body"]): number {
  let n = 0;
  for (const b of body) {
    if (b.kind !== "para") continue;
    const runs = b.runs;
    if (runs.every((r) => r.kind === "math")) continue;
    for (const r of runs) if (r.kind === "math") n++;
  }
  return n;
}

/* ------------------------------------------------------------------- HTML -- */

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function reportHtml(report: ConversionReport): string {
  const rows = report.ledger
    .map(
      (l) =>
        `<tr><td>${l.kind}</td><td>${esc(l.area)}</td><td><code>${esc(l.reasonCode)}</code></td><td>${esc(l.message)}</td><td>${esc(
          l.location.nearestHeading ?? "",
        )}</td><td>${l.location.paraIndex ?? ""}</td></tr>`,
    )
    .join("\n");
  const cites = report.citations
    .map(
      (c) =>
        `<tr><td><code>${esc(c.key)}</code></td><td>${esc(c.family)}</td><td>${esc(c.entryType)}</td><td>${c.confidence.toFixed(2)}</td><td>${c.edited ? "✎" : ""}</td><td>${c.uncited ? "nocite" : ""}</td><td>${esc(c.title ?? "")}</td></tr>`,
    )
    .join("\n");
  const phs = report.placeholders
    .map(
      (p) =>
        `<tr><td>${esc(p.what)}</td><td>${esc(p.why)}</td><td>${esc(p.where)}</td><td>${esc(p.toFix)}</td></tr>`,
    )
    .join("\n");
  const lint = report.lint
    .map((l) => `<tr><td><code>${l.rule}</code></td><td>${l.severity}</td><td>${esc(l.message)}</td></tr>`)
    .join("\n");
  const pre = report.preflight.findings
    .map(
      (f) =>
        `<tr><td><code>${esc(f.messageKey)}</code></td><td>${f.severity}</td><td>${f.count}</td><td>${esc(f.willDo)}</td><td>${esc(f.canDo)}</td></tr>`,
    )
    .join("\n");
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>OmniTeX conversion report — ${esc(report.source.name)}</title>
<style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;margin:2rem auto;max-width:60rem;padding:0 1rem;color:#1a1a2e;background:#fafafa}
h1,h2{color:#16213e}table{border-collapse:collapse;width:100%;font-size:.9rem;margin:.5rem 0 1.5rem}
th,td{border:1px solid #ccc;padding:.4rem .5rem;text-align:left;vertical-align:top}
th{background:#e8e8f0}code{background:#eef;padding:.1rem .3rem}
.badge{display:inline-block;padding:.2rem .6rem;border-radius:.3rem;color:#fff;font-weight:600}
.low{background:#2a9d8f}.medium{background:#e9a03b}.high{background:#d64545}
</style></head><body>
<h1>OmniTeX conversion report</h1>
<p><strong>Source:</strong> ${esc(report.source.name)} <span style="color:#666">(sha256 ${esc(report.source.sha256.slice(0, 16))}…, ${report.source.sizeBytes} bytes)</span><br>
<strong>Target:</strong> ${esc(report.target.name)} (${esc(report.target.engine)})<br>
<strong>Forecast:</strong> <span class="badge ${report.preflight.forecast}">${report.preflight.forecast}</span> — drivers: ${report.preflight.drivers.map(esc).join(", ") || "—"}</p>
<h2>What will change (${report.placeholders.length} placeholders)</h2>
<table><tr><th>What</th><th>Why</th><th>Where</th><th>To fix</th></tr>${phs || '<tr><td colspan="4">No placeholders — every source element was converted.</td></tr>'}</table>
<h2>Pre-flight findings</h2>
<table><tr><th>Check</th><th>Severity</th><th>Count</th><th>What OmniTeX will do</th><th>What you can do in Word first</th></tr>${pre || '<tr><td colspan="5">None.</td></tr>'}</table>
<h2>Citations (${report.citations.length})</h2>
<table><tr><th>Key</th><th>Family</th><th>Type</th><th>Conf.</th><th>Edited</th><th>Uncited</th><th>Title</th></tr>${cites || '<tr><td colspan="7">None.</td></tr>'}</table>
<h2>Lint</h2>
<table><tr><th>Rule</th><th>Severity</th><th>Message</th></tr>${lint || '<tr><td colspan="3">Clean.</td></tr>'}</table>
<h2>Full conversion ledger</h2>
<table><tr><th>Kind</th><th>Area</th><th>Reason</th><th>Message</th><th>Nearest heading</th><th>Para</th></tr>${rows || '<tr><td colspan="6">Empty.</td></tr>'}</table>
<p style="color:#666;font-size:.8rem">omnitex ${esc(report.tool.version)} · deterministic export · zero network</p>
</body></html>
`;
}

/* ------------------------------------------------------------ README_FIRST -- */

function readmeFirst(sourceBase: string, target: TargetManifest, report: ConversionReport): string {
  const byo =
    !target.clsBundled && target.clsUpstream
      ? [
          "",
          "BRING-YOUR-OWN CLASS (licensing):",
          `  main.tex uses ${target.documentclass}, which OmniTeX does not bundle (${target.clsUpstream.licence}).`,
          `  Import the class file (and ${target.bstFile ?? "the reference style"}.bst) from: ${target.clsUpstream.url}`,
          "  Until then, preview-main.tex compiles standalone — same content, generic layout.",
          "",
        ].join("\n")
      : "";
  const en = [
    "==============================================",
    " OmniTeX export — read this first",
    "==============================================",
    "",
    `Source: ${sourceBase}.docx  →  Target: ${target.name} (${target.engine})`,
    "",
    "What is here:",
    "  main.tex                  the manuscript (LaTeX)",
    "  refs.bib                  references rebuilt from citation records",
    "  figures/                  images, metadata stripped",
    "  originals/                original bytes of anything transformed",
    "  omnitex.lock.json         stable cite keys — keep it with the source file",
    "  conversion-report.html    open this first: placeholders, findings, ledger",
    "",
    `Placeholders in the output: ${report.placeholders.length}`,
    `  search main.tex for [[ to find them; details in conversion-report.html`,
    "",
    "  If you chose 'Create a PDF preview' in the desktop app (or used",
    "  'omnitex convert --pdf'), a main.pdf sits in this folder — open it",
    "  with any PDF viewer. It is a preview build, not a submission artifact.",
    "",
    "How to get a PDF:",
    "  1. desktop app: tick 'Create a PDF preview' — it compiles offline,",
    "     no TeX installation needed.",
    "  2. command line: omnitex convert <file.docx> --pdf",
    `  3. with your own TeX: latexmk -r latexmkrc  (or: ${target.engine} -interaction=nonstopmode main.tex + bibtex)`,
    "  4. Overleaf: upload the whole ZIP via New Project → Upload Project",
    "     (best for the exact journal layout).",
    "",
    "The reproducible ZIP (next to this project/ folder) is the artifact to",
    "upload — it never contains the PDF, so byte-identity is preserved.",
    byo,
    "",
  ].join("\n");
  const zh = [
    "----------------------------------------------",
    " 中文说明（OmniTeX 导出包）",
    "----------------------------------------------",
    "  main.tex 即论文正文；refs.bib 为参考文献；figures/ 为图片（已清理元数据）。",
    "  conversion-report.html 列出所有占位符与转换明细，请先打开查看。",
    `  占位符数量：${report.placeholders.length}（在 main.tex 中搜索 [[ 可定位）`,
    "  PDF：桌面应用勾选 'Create a PDF preview' 即可离线生成 main.pdf；命令行用 omnitex convert --pdf。",
    `  本地编译：latexmk -r latexmkrc（或 ${target.engine} 编译 main.tex 并运行 bibtex）。`,
    "  Overleaf：New Project → Upload Project 上传整个 ZIP 即可（期刊排版以 Overleaf 为准）。",
    "",
  ].join("\n");
  const ar = [
    "----------------------------------------------",
    " تعليمات بالعربية (حزمة OmniTeX)",
    "----------------------------------------------",
    "  main.tex هو نص المقال، و refs.bib هو قائمة المراجع، و figures/ هي الصور بعد تنظيف البيانات الوصفية.",
    "  افتح conversion-report.html أولاً لرؤية العناصر النائبة وتفاصيل التحويل.",
    `  عدد العناصر النائبة: ${report.placeholders.length} (ابحث عن الرمز [[ في main.tex)`,
    "  PDF: في تطبيق سطح المكتب فعّل خيار Create a PDF preview ليُنشأ main.pdf دون اتصال بالإنترنت، أو استخدم الأمر omnitex convert --pdf.",
    `  للترجمة محلياً: latexmk -r latexmkrc (أو ${target.engine} ثم bibtex).`,
    "  في Overleaf: New Project ثم Upload Project وارفع الملف المضغوط كاملاً (التنسيق النهائي للمجلة يُبنى في Overleaf).",
    "",
  ].join("\n");
  return `${en}\n${zh}\n${ar}omnitex ${TOOL_VERSION} · deterministic export · zero network\n`;
}

/** Convenience: build + pack into a deterministic ZIP. */
export function exportZip(input: ProjectInput): { zip: Uint8Array; report: ConversionReport; files: ZipInput[] } {
  const { files, report } = buildProject(input);
  const zip = buildZip(files);
  return { zip, report, files };
}

/** sha256 helper re-export for CLI. */
export { sha256HexSync, wrapLatex };
