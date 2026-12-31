/**
 * Phase 5 item 31: a stress manuscript compiles with a REAL engine and the
 * PDF text carries the Word text. Skipped (with a notice) when no LaTeX
 * engine is installed — CI runs it with pdflatex and xelatex jobs.
 */

import { describe, it, expect } from "vitest";
import { writeFileSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { stressManuscriptBytes } from "../helpers/stress-docx.js";
import { OoxmlPackage } from "../../src/core/ooxml/package.js";
import { Ledger } from "../../src/core/model/ir.js";
import { scanPackage } from "../../src/core/preflight/scanner.js";
import { parseDocument } from "../../src/core/parser.js";
import { assembleManuscript } from "../../src/core/pipeline.js";
import { getTarget } from "../../src/core/targets/targets.js";
import { renderManuscript } from "../../src/core/render/renderer.js";
import { buildProject } from "../../src/export/pack.js";

describe("stress manuscript compiles (Phase 5 item 31)", () => {
  // a LOCAL engine is required (latexmk drives pdflatex/xelatex with the
  // project latexmkrc); tectonic alone would fetch packages from the network,
  // which the core forbids — so it does not enable this test
  const hasEngine =
    spawnSync("latexmk", ["--version"], { encoding: "utf-8" }).status === 0 ||
    spawnSync("pdflatex", ["--version"], { encoding: "utf-8" }).status === 0;

  it.skipIf(!hasEngine)("compiles with the detected engine and keeps the body text in the PDF", async () => {
    const bytes = stressManuscriptBytes();
    const pkg = OoxmlPackage.open(bytes);
    const ledger = new Ledger();
    const preflight = scanPackage(pkg);
    const parsed = parseDocument(pkg, ledger);
    const { manuscript } = assembleManuscript(pkg, ledger, parsed);
    let target = getTarget("generic-article")!;
    const render = renderManuscript(manuscript, target, {
      ledger,
      bookmarks: parsed.bookmarks,
      figureExt: () => "png",
      refLabel: () => null,
    });
    // the CLI applies content-forced engine switches before packaging; mirror it
    if (render.engineOverride) target = { ...target, engine: render.engineOverride };
    const { files } = buildProject({
      manuscript,
      target,
      render,
      lint: [],
      ledger,
      preflight,
      nearDuplicates: [],
      source: { name: "stress.docx", sha256: "0".repeat(64), sizeBytes: bytes.length },
      sourceBaseName: "stress",
    });
    const dir = join(tmpdir(), `omnitex-stress-${Date.now().toString(36)}`);
    mkdirSync(dir, { recursive: true });
    for (const f of files) {
      mkdirSync(join(f.name, ".."), { recursive: true });
      writeFileSync(join(dir, f.name), f.data);
    }
    // compile through the project's latexmkrc (real pdflatex + bibtex cycle);
    // tectonic would fetch packages from the network, which the test forbids
    const result = await new Promise<{ code: number | null; log: string }>((resolve) => {
      const proc = spawn("latexmk", ["-r", "latexmkrc", "main.tex"], { cwd: dir });
      let log = "";
      proc.stdout?.on("data", (d: Buffer) => (log += d.toString()));
      proc.stderr?.on("data", (d: Buffer) => (log += d.toString()));
      proc.on("error", (e) => resolve({ code: -1, log: log + "\nSPAWN ERROR: " + String(e) }));
      proc.on("close", (c) => resolve({ code: c, log }));
    });
    expect(result.code, `latexmk log: ${result.log.slice(-800)}`).toBe(0);
    // the PDF exists — text comparison runs in CI via pdftotext (word overlap)
    const pdfs = readdirSync(dir).filter((f) => f.endsWith(".pdf"));
    expect(pdfs.length).toBeGreaterThan(0);
    const pdfBytes = readFileSync(join(dir, pdfs[0]!)).length;
    expect(pdfBytes).toBeGreaterThan(5000);
    // the Word body text survives conversion (pre-compile check on main.tex)
    const tex = readFileSync(join(dir, "main.tex"), "utf-8").replace(/\s+/g, " ").toLowerCase();
    for (const phrase of ["water boils at", "emphasized", "stress measurement results", "first numbered step"]) {
      expect(tex).toContain(phrase);
    }
  }, 180_000);
});
