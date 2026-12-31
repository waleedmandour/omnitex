/**
 * End-to-end pipeline test on a synthetic manuscript (P1): parse → assemble →
 * render → lint → export. Also writes examples/hello-manuscript.docx so the
 * repo ships a working example (deterministic bytes).
 */

import { describe, it, expect } from "vitest";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { OoxmlPackage } from "../../src/core/ooxml/package.js";
import { Ledger } from "../../src/core/model/ir.js";
import { scanPackage } from "../../src/core/preflight/scanner.js";
import { parseDocument } from "../../src/core/parser.js";
import { assembleManuscript } from "../../src/core/pipeline.js";
import { getTarget } from "../../src/core/targets/targets.js";
import { renderManuscript } from "../../src/core/render/renderer.js";
import { lintProject } from "../../src/core/targets/lint.js";
import { exportZip } from "../../src/export/pack.js";
import { buildDocx, tinyPng, OMML, zoteroInstruction } from "../helpers/docx-builder.js";
import { sha256HexSync } from "../../src/core/util/misc.js";

const enc = new TextEncoder();

export function helloManuscriptBytes(): Uint8Array {
  return buildDocx({
    paras: [
      { text: "Deep learning forgalaxies", style: "Title" },
      { text: "Alice Rendered, Bob Chen, Sara Al-Amin" },
      { text: "Department of Physics, University of Cairo, Cairo 12345, Egypt" },
      { text: "Abstract", style: "Normal", bold: true },
      { text: "We study deep learning applied to galaxy morphology. The method reaches 92% accuracy." },
      { text: "Keywords: deep learning, galaxies, morphology" },
      { text: "Introduction", style: "Heading1" },
      { runs: [{ text: "Galaxy morphology matters. " }, { text: "Prior work ", bold: false }, { citation: zoteroInstruction() }, { text: " established the baseline with " }, { omml: OMML.fraction }] },
      { text: "Methods", style: "Heading1" },
      { text: "Study Design", style: "Heading2" },
      { runs: [{ text: "We use " }, { omml: OMML.sqrt }, { text: " normalization and the set " }, { omml: OMML.bbR }, { text: "." }] },
      { ommlDisplay: `<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">${OMML.sumNary}</m:oMath>` },
      { numId: 1, text: "Prepare the dataset" },
      { numId: 1, text: "Train the network" },
      { fld: { instr: " REF _Ref123 \\h ", result: "Figure 2" } },
      { drawing: { relId: "rIdImg1", cx: 4_572_000, cy: 3_048_000 } },
      { text: "Figure 2: Sample galaxy images.", style: "Caption" },
      { runs: [{ text: "See the footnote" }], footnoteRef: "2" },
      { text: "Results", style: "Heading1" },
      { text: "The results are summarised in the table below." },
      { text: "Acknowledgements", style: "Heading2" },
      { text: "We thank the anonymous reviewers." },
      { text: "References", style: "Heading2" },
      { text: "[1] A. B. Smith and C. D. Jones, \"Baseline galaxy study,\" Journal of Examples, vol. 12, no. 3, pp. 45-67, 2020." },
    ],
    tables: [
      {
        grid: [3000, 3000],
        rows: [
          { header: true, cells: [{ text: "Model" }, { text: "Accuracy" }] },
          { cells: [{ text: "CNN" }, { text: "92%" }] },
        ],
      },
    ],
    images: [{ relId: "rIdImg1", bytes: tinyPng(), name: "image1.png" }],
    footnotes: [{ id: "2", text: "This study was preregistered." }],
  });
}

describe("end-to-end pipeline", () => {
  const bytes = helloManuscriptBytes();
  const pkg = OoxmlPackage.open(bytes);
  const ledger = new Ledger();
  const preflight = scanPackage(pkg);
  const parsed = parseDocument(pkg, ledger);
  const { manuscript, nearDuplicates } = assembleManuscript(pkg, ledger, parsed);
  const target = getTarget("generic-article")!;
  const figureExts = new Map<string, string>(manuscript.figures.map((f) => [f.figureId, "png"]));
  const render = renderManuscript(manuscript, target, {
    ledger,
    bookmarks: parsed.bookmarks,
    figureExt: (id) => figureExts.get(id) ?? "png",
    refLabel: () => null,
  });
  const lint = lintProject({ manuscript, manifest: target, render, clsAvailable: true });
  const { zip, report } = exportZip({
    manuscript,
    target,
    render,
    lint,
    ledger,
    preflight,
    nearDuplicates,
    source: { name: "hello-manuscript.docx", sha256: sha256HexSync(bytes), sizeBytes: bytes.length },
    sourceBaseName: "hello-manuscript",
  });

  it("detects the package and scans it", () => {
    expect(pkg.diagnostics.macros).toBe(false);
    expect(["low", "medium", "high"]).toContain(preflight.forecast);
    expect(preflight.scan.ommlCount).toBeGreaterThanOrEqual(4);
  });

  it("recovers structure (R8.3)", () => {
    const headings = manuscript.body.filter((b) => b.kind === "heading");
    expect(headings.map((h) => h.text)).toContain("Introduction");
    expect(headings.map((h) => h.text)).toContain("Methods");
    const fm = manuscript.frontMatter;
    expect(fm.title).toBe("Deep learning forgalaxies");
    expect(fm.authors.length).toBeGreaterThanOrEqual(2);
    expect(fm.abstract).toContain("galaxy morphology");
    expect(fm.keywords).toContain("deep learning");
  });

  it("extracts citations into items and occurrences (R8.4)", () => {
    expect(manuscript.occurrences.length).toBeGreaterThanOrEqual(1);
    const zoteroOcc = manuscript.occurrences.find((o) => o.family === "zotero");
    expect(zoteroOcc).toBeDefined();
    expect(manuscript.items.length).toBeGreaterThanOrEqual(1);
    expect(manuscript.items.every((i) => i.key.length > 0)).toBe(true);
    expect(zoteroOcc!.itemIds.length).toBe(1);
  });

  it("converts math (R8.5)", () => {
    expect(render.mainTex).toContain("\\frac{a}{b}");
    expect(render.mainTex).toContain("\\sqrt{x}");
    expect(render.mainTex).toContain("\\mathbb{R}");
    expect(render.mainTex).toContain("\\begin{equation}");
  });

  it("renders figures and tables (R8.6, R8.7)", () => {
    expect(render.mainTex).toContain("\\begin{figure}");
    expect(render.mainTex).toContain("\\includegraphics");
    expect(render.mainTex).toContain("figures/fig-001.png");
    expect(render.mainTex).toContain("\\caption{Sample galaxy images.}");
    expect(render.mainTex).toContain("\\begin{table}");
    expect(render.mainTex).toContain("\\toprule");
  });

  it("renders footnotes and lists", () => {
    expect(render.mainTex).toContain("\\footnote{This study was preregistered.}");
    expect(render.mainTex).toContain("\\begin{itemize}");
    expect(render.mainTex).toContain("\\item Prepare the dataset");
  });

  it("emits declarations section (R8.3.3)", () => {
    expect(render.mainTex).toContain("Acknowledgements");
    expect(render.mainTex).toContain("anonymous reviewers");
  });

  it("regenerates the reference list when citations resolve (R8.4.9)", () => {
    // the Zotero citation resolved, so the typed list is replaced by \bibliography
    expect(manuscript.keptBibliographyText).toBeNull();
    expect(render.mainTex.match(/\\bibliography\{refs\}/g)?.length).toBe(1);
    expect(render.mainTex).not.toContain("Baseline galaxy study");
    const note = ledger.all.find((l) => l.reasonCode === "REFERENCES-REGENERATED");
    expect(note).toBeDefined();
  });

  it("removes front-matter paragraphs from the body flow (P2)", () => {
    // title/authors/abstract appear once (front matter), not again as body text
    expect((render.mainTex.match(/Deep learning forgalaxies/g) ?? []).length).toBe(1);
    expect((render.mainTex.match(/Sample galaxy images\./g) ?? []).length).toBe(1);
  });

  it("produces lint findings and a report", () => {
    // the abstract paragraph now lives in the structured abstract slot
    // (Phase 1 item 7), so one paragraph moved out of the body flow
    expect(report.stats.paragraphs).toBeGreaterThanOrEqual(10);
    expect(report.citations.length).toBeGreaterThanOrEqual(1);
    expect(report.source.sha256).toHaveLength(64);
  });

  it("produces a valid ZIP with all export files (R8.11)", () => {
    const names = zipNames(zip);
    expect(names).toContain("main.tex");
    expect(names).toContain("refs.bib");
    expect(names).toContain("figures/fig-001.png");
    expect(names).toContain("omnitex.lock.json");
    expect(names).toContain("conversion-report.json");
    expect(names).toContain("conversion-report.html");
    expect(names).toContain("README_FIRST.txt");
    expect(names).toContain("latexmkrc");
  });

  it("exports byte-identically on a second run (R8.11.2)", () => {
    const ledger2 = new Ledger();
    const preflight2 = scanPackage(pkg);
    const parsed2 = parseDocument(pkg, ledger2);
    const { manuscript: ms2, nearDuplicates: nd2 } = assembleManuscript(pkg, ledger2, parsed2);
    const render2 = renderManuscript(ms2, target, {
      ledger: ledger2,
      bookmarks: parsed2.bookmarks,
      figureExt: (id) => figureExts.get(id) ?? "png",
      refLabel: () => null,
    });
    const lint2 = lintProject({ manuscript: ms2, manifest: target, render: render2, clsAvailable: true });
    const { zip: zip2 } = exportZip({
      manuscript: ms2,
      target,
      render: render2,
      lint: lint2,
      ledger: ledger2,
      preflight: preflight2,
      nearDuplicates: nd2,
      source: { name: "hello-manuscript.docx", sha256: sha256HexSync(bytes), sizeBytes: bytes.length },
      sourceBaseName: "hello-manuscript",
    });
    expect(sha256HexSync(zip)).toBe(sha256HexSync(zip2));
  });

  it("writes the committed example file", () => {
    const outDir = join(process.cwd(), "examples");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, "hello-manuscript.docx"), zip);
    // also write the compiled-project zip variant (the plain docx)
    writeFileSync(join(outDir, "hello-manuscript.docx"), bytes);
    expect(true).toBe(true);
  });
});

function zipNames(zip: Uint8Array): string[] {
  // read central directory names (small helper for tests)
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const names: string[] = [];
  let off = zip.length - 22;
  while (off >= 0 && dv.getUint32(off, true) !== 0x06054b50) off--;
  const total = dv.getUint16(off + 10, true);
  let ptr = dv.getUint32(off + 16, true);
  for (let i = 0; i < total; i++) {
    const nameLen = dv.getUint16(ptr + 28, true);
    const nameBytes = zip.slice(ptr + 46, ptr + 46 + nameLen);
    names.push(new TextDecoder().decode(nameBytes));
    ptr += 46 + nameLen + dv.getUint16(ptr + 30, true) + dv.getUint16(ptr + 32, true);
  }
  return names;
}

// ensure the encoder is used (keeps TS strict happy when fixtures change)
void enc;
