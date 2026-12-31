#!/usr/bin/env node
/**
 * OmniTeX CLI (R8.8/R8.11):
 *   omnitex convert <file.docx> --target <id> [--out dir] [--zip] [--compile-check] [--pdf]
 *                                [--tectonic PATH] [--bundle FILE] [--lock file]
 *   omnitex preflight <file.docx> [--json]
 *   omnitex targets
 *   omnitex --version
 *
 * Exit codes: 0 success · 2 usage error · 3 package error · 4 conversion error.
 */

import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { resolve, basename, join } from "node:path";
import { OoxmlPackage } from "../core/ooxml/package.js";
import { PackageError } from "../core/ooxml/zip.js";
import { Ledger } from "../core/model/ir.js";
import { scanPackage } from "../core/preflight/scanner.js";
import { parseDocument } from "../core/parser.js";
import { assembleManuscript } from "../core/pipeline.js";
import { getTarget, TARGET_IDS } from "../core/targets/targets.js";
import { renderManuscript } from "../core/render/renderer.js";
import { lintProject } from "../core/targets/lint.js";
import { exportZip, TOOL_VERSION } from "../export/pack.js";
import { compileCheck, createPdf } from "../export/compile-check.js";
import { sha256HexSync } from "../core/util/misc.js";

interface CliArgs {
  command: string;
  file?: string | undefined;
  target?: string | undefined;
  out?: string | undefined;
  zip?: boolean;
  compileCheck?: boolean;
  pdf?: boolean;
  tectonic?: string | undefined;
  bundle?: string | undefined;
  lock?: string | undefined;
  json?: boolean;
  template?: string | undefined;
  name?: string | undefined;
  sample?: string | undefined;
}

function parseArgs(argv: string[]): CliArgs | null {
  const args: CliArgs = { command: argv[0] ?? "" };
  const rest = argv.slice(1);
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    switch (a) {
      case "--target":
        args.target = rest[++i];
        break;
      case "--out":
        args.out = rest[++i];
        break;
      case "--zip":
        args.zip = true;
        break;
      case "--compile-check":
        args.compileCheck = true;
        break;
      case "--pdf":
        args.pdf = true;
        break;
      case "--tectonic":
        args.tectonic = rest[++i];
        break;
      case "--bundle":
        args.bundle = rest[++i];
        break;
      case "--lock":
        args.lock = rest[++i];
        break;
      case "--json":
        args.json = true;
        break;
      case "--template":
        args.template = rest[++i];
        break;
      case "--name":
        args.name = rest[++i];
        break;
      case "--sample":
        args.sample = rest[++i];
        break;
      default:
        if (a.startsWith("--")) return null;
        if (!args.file) args.file = a;
        else if (args.command === "") args.command = a;
        else if (args.command === "template" && args.target === undefined) args.target = a;
        else return null;
    }
  }
  return args;
}

function usage(): string {
  return [
    "OmniTeX — convert Word manuscripts to submission-ready LaTeX.",
    "",
    "Usage:",
    "  omnitex convert <file.docx> --target <id> [--out DIR] [--zip] [--compile-check] [--pdf]\n" +
    "                                [--tectonic PATH] [--bundle FILE] [--lock FILE] [--json]\n" +
    "                                [--template <id>]",
    "  omnitex template add <file.zip|.cls> [--sample file.tex] [--name <label>] [--json]",
    "  omnitex template list",
    "  omnitex template remove <id>",
    "  omnitex preflight <file.docx> [--json]",
    "  omnitex targets",
    "  omnitex --version",
    "",
    "  The reproducible ZIP and the unpacked project/ are always written;",
    "  --zip is kept for compatibility. --json wraps a machine-readable",
    "  summary in OMNITEX_JSON_BEGIN/END markers (desktop UI integration).",
    "",
    "Targets: " + TARGET_IDS.join(", "),
    "",
    "Privacy: OmniTeX works fully offline. Your manuscript never leaves this machine.",
  ].join("\n");
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "--help" || argv[0] === "-h") {
    console.log(usage());
    return 0;
  }
  if (argv[0] === "--version" || argv[0] === "version") {
    console.log(`omnitex ${TOOL_VERSION}`);
    return 0;
  }
  const args = parseArgs(argv);
  if (!args) {
    console.error(usage());
    return 2;
  }

  if (args.command === "targets") {
    for (const id of TARGET_IDS) {
      const t = getTarget(id)!;
      console.log(`${id.padEnd(18)} ${t.name}  [${t.engine}${t.clsBundled ? "" : ", bring-your-own class"}]`);
    }
    return 0;
  }

  if (args.command === "preflight") {
    if (!args.file) {
      console.error("preflight: missing <file.docx>");
      return 2;
    }
    const bytes = readFileSync(resolve(args.file));
    const pkg = OoxmlPackage.open(bytes);
    const report = scanPackage(pkg);
    if (args.json) {
      console.log(JSON.stringify({ findings: report.findings, forecast: report.forecast, drivers: report.drivers, scan: report.scan }, null, 2));
    } else {
      console.log(`Pre-flight: ${report.forecast} forecast (drivers: ${report.drivers.join(", ") || "—"})`);
      for (const f of report.findings) {
        console.log(`  [${f.severity.toUpperCase()}] ${f.messageKey} ×${f.count}`);
        console.log(`      will do: ${f.willDo}`);
        if (f.canDo) console.log(`      in Word: ${f.canDo}`);
      }
    }
    return 0;
  }

  if (args.command === "template") {
    return templateCommand(args);
  }

  if (args.command !== "convert") {
    console.error(usage());
    return 2;
  }
  if (!args.file) {
    console.error("convert: missing <file.docx>");
    return 2;
  }
  let targetOverride: TargetManifest | null = null;
  let templateFiles: Array<{ name: string; sha256: string; bytes: Uint8Array }> | null = null;
  if (args.template) {
    const entry = loadTemplateStoreEntry(args.template);
    if (!entry) {
      console.error(`convert: unknown template "${args.template}" — see: omnitex template list`);
      return 2;
    }
    targetOverride = buildTemplateManifest(entry.profile);
    templateFiles = loadTemplateStoreFiles(entry.dir);
  }
  const targetId = args.target ?? (args.template ? `template-${args.template}` : "generic-article");
  const target = targetOverride ?? getTarget(args.target ?? "generic-article");
  if (!target) {
    console.error(`convert: unknown target "${targetId}" — available: ${TARGET_IDS.join(", ")}`);
    return 2;
  }

  const filePath = resolve(args.file);
  const bytes = readFileSync(filePath);
  const sourceName = basename(filePath);
  const sourceBaseName = sourceName.replace(/\.docx$/i, "");

  try {
    const ledger = new Ledger();
    const pkg = OoxmlPackage.open(bytes);
    const preflight = scanPackage(pkg);
    console.log(`Pre-flight: ${preflight.forecast} forecast`);

    const parsed = parseDocument(pkg, ledger);
    const lockData = args.lock ? JSON.parse(readFileSync(resolve(args.lock), "utf-8")) : undefined;
    const { manuscript, nearDuplicates } = assembleManuscript(pkg, ledger, parsed, {
      lockedKeys: lockData?.citeKeys,
    });

    const bookmarks = parsed.bookmarks;
    const figureExtMap = new Map<string, string>();
    for (const fig of manuscript.figures) {
      if (!fig.bytes || fig.bytes.length === 0) continue;
      const fmt = fig.ext.toLowerCase();
      figureExtMap.set(fig.figureId, fmt === "jpeg" ? "jpg" : fmt === "tif" ? "tiff" : fmt);
    }
    const render = renderManuscript(manuscript, target, {
      ledger,
      bookmarks,
      figureExt: (figureId) => figureExtMap.get(figureId) ?? "png",
      refLabel: () => null,
    });

    const lint = lintProject({ manuscript, manifest: target, render, clsAvailable: target.clsBundled });

    // Content-forced engine switch (Phase 2 item 13): Arabic text in a
    // pdflatex target flips the project to XeLaTeX — latexmkrc and the report
    // record the engine that is actually used.
    const effectiveTarget = render.engineOverride ? { ...target, engine: render.engineOverride } : target;

    // Bring-your-own class targets (sn-jnl, interact, lre): main.tex references
    // a class the author must import, so also render a generic-article preview
    // that compiles standalone (the lint finding already says so).
    let previewMainTex: string | undefined;
    if (!target.clsBundled) {
      const generic = getTarget("generic-article")!;
      const previewRender = renderManuscript(manuscript, generic, {
        ledger,
        bookmarks,
        figureExt: (figureId) => figureExtMap.get(figureId) ?? "png",
        refLabel: () => null,
      });
      previewMainTex = previewRender.mainTex;
    }

    const { zip, report, files } = exportZip({
      manuscript,
      target: effectiveTarget,
      ...(templateFiles ? { templateFiles } : {}),
      render,
      lint,
      ledger,
      preflight,
      nearDuplicates,
      source: { name: sourceName, sha256: sha256HexSync(bytes), sizeBytes: bytes.length },
      sourceBaseName,
      ...(previewMainTex !== undefined ? { previewMainTex } : {}),
    });
    void files;

    // ---- output
    const outDir = resolve(args.out ?? `build/${sourceBaseName}-${targetId}`);
    mkdirSync(outDir, { recursive: true });
    const zipPath = join(outDir, `${sourceBaseName}-${targetId}.zip`);
    writeFileSync(zipPath, zip);
    console.log(`Wrote ${zipPath} (${zip.length} bytes, ${files.length} files)`);

    // The unpacked project is always written: the conversion report and the
    // Overleaf workflow both live in it. --zip is accepted for compatibility
    // (the ZIP is written unconditionally as a core artifact).
    {
      for (const f of files) {
        const p = join(outDir, "project", f.name);
        mkdirSync(join(p, ".."), { recursive: true });
        writeFileSync(p, f.data);
      }
      console.log(`Unpacked project: ${join(outDir, "project")}`);
    }

    // ---- optional offline PDF preview (R8.12)
    let pdfSummary: Awaited<ReturnType<typeof createPdf>> | null = null;
    if (args.pdf) {
      const entry = !target.clsBundled && previewMainTex ? "preview-main.tex" : "main.tex";
      pdfSummary = await createPdf(join(outDir, "project"), entry, {
        tectonic: args.tectonic,
        bundle: args.bundle,
      });
      if (pdfSummary.attempted && pdfSummary.ok) {
        console.log(`PDF preview: ${pdfSummary.path} (${pdfSummary.bytes} bytes, bundled ${pdfSummary.engine})`);
      } else if (pdfSummary.attempted) {
        console.log(`PDF preview: FAILED — ${pdfSummary.message}`);
        console.error(pdfSummary.logTail.slice(-2000));
      } else {
        console.log(`PDF preview: skipped — ${pdfSummary.message}`);
      }
    }

    // ---- optional compile check (R8.10.5)
    if (args.compileCheck) {
      // Bring-your-own targets: main.tex needs the author's class file, so the
      // check compiles the standalone generic preview instead.
      const entry = !target.clsBundled && previewMainTex ? "preview-main.tex" : "main.tex";
      const result = await compileCheck(join(outDir, "project"), entry);
      if (!result.ran) {
        console.log(`Compile check: skipped — ${result.logTail}`);
      } else {
        console.log(`Compile check: ${result.ok ? "SUCCESS" : "FAILED"} (${result.engine}, ${result.pdfBytes ?? 0} bytes PDF${entry !== "main.tex" ? `, entry: ${entry}` : ""})`);
        if (!result.ok) {
          console.error(result.logTail);
          return 4;
        }
      }
    }

    // ---- report summary
    console.log(`Placeholders: ${report.placeholders.length} · ledger rows: ${report.ledger.length} · lint findings: ${report.lint.length}`);
    if (report.placeholders.length > 0) {
      console.log(`  see ${join(outDir, "project", "conversion-report.html")}`);
    }
    if (args.json) {
      // Machine-readable summary for integrations (desktop UI). Emitted
      // between sentinel markers so consumers can slice stdout reliably.
      console.log("OMNITEX_JSON_BEGIN");
      console.log(JSON.stringify({
        command: "convert",
        target: targetId,
        source: report.source,
        outDir,
        zipPath,
        zipBytes: zip.length,
        files: files.length,
        pdf: pdfSummary
          ? {
              attempted: pdfSummary.attempted,
              ok: pdfSummary.ok,
              engine: pdfSummary.engine,
              path: pdfSummary.path,
              bytes: pdfSummary.bytes,
              message: pdfSummary.message,
            }
          : null,
        stats: report.stats,
        forecast: preflight.forecast,
        findings: preflight.findings.map((f) => ({ id: f.id, severity: f.severity, count: f.count, messageKey: f.messageKey })),
        citations: report.citations,
        lintFindings: report.lint,
        placeholders: report.placeholders,
        nearDuplicates: report.nearDuplicates,
        // the human-facing report is the HTML; the JSON stays available for
        // integrations (Phase 5 item 29: "Open report" must not open the JSON)
        reportPath: join(outDir, "project", "conversion-report.html"),
        reportJsonPath: join(outDir, "project", "conversion-report.json"),
      }));
      console.log("OMNITEX_JSON_END");
    }
    return 0;
  } catch (e) {
    if (e instanceof PackageError) {
      console.error(`Package error: ${e.message}`);
      return 3;
    }
    console.error(`Conversion failed: ${e instanceof Error ? e.message : String(e)}`);
    return 4;
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);

/* ------------------------------------------------------ templates (Phase 4) -- */

import { readdirSync, rmSync, existsSync, copyFileSync, mkdirSync as mkDirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename as baseName } from "node:path";
import { buildZip as buildTemplateZip } from "../core/ooxml/zip.js";
import { importTemplateZip, type TemplateProfile } from "../core/templates/importer.js";
import type { TargetManifest } from "../core/targets/targets.js";

interface TemplateStoreEntry {
  dir: string;
  profile: TemplateProfile;
}

function templateStoreRoot(): string {
  return process.env.OMNITEX_TEMPLATES_DIR ?? join(homedir(), ".omnitex", "templates");
}

function readStoreProfile(dir: string): TemplateProfile {
  return JSON.parse(readFileSync(join(dir, "template.json"), "utf-8")) as TemplateProfile;
}

function loadTemplateStoreEntry(id: string): TemplateStoreEntry | null {
  const dir = join(templateStoreRoot(), id);
  const profilePath = join(dir, "template.json");
  if (!existsSync(profilePath)) return null;
  return { dir, profile: readStoreProfile(dir) };
}

function loadTemplateStoreFiles(dir: string): Array<{ name: string; sha256: string; bytes: Uint8Array }> {
  const out: Array<{ name: string; sha256: string; bytes: Uint8Array }> = [];
  const filesDir = join(dir, "files");
  if (!existsSync(filesDir)) return out;
  for (const name of readdirSync(filesDir).sort()) {
    const bytes = readFileSync(join(filesDir, name));
    out.push({ name, sha256: sha256HexSync(bytes), bytes });
  }
  return out;
}

/** The renderer target a stored template drives (Phase 4 item 25). */
function buildTemplateManifest(profile: TemplateProfile): TargetManifest {
  const macros = profile.family === "generic" ? "generic" : profile.family;
  return {
    id: `template-${profile.id}`,
    name: `User template: ${profile.name}`,
    publisher: "User template",
    engine: profile.engine,
    documentclass: profile.documentclass,
    clsBundled: false,
    clsUpstream: null,
    texLiveRequirement: "any",
    packages: profile.packages,
    bibliography: profile.bibliography,
    bstFile: profile.bstFile,
    frontMatterMacros: macros,
    classSetsBibliographystyle: profile.classSetsBibliographystyle,
    ...(profile.preambleLines.length > 0 ? { customPreamble: profile.preambleLines } : {}),
    templateId: profile.id,
    notes: profile.notes,
  };
}

/** Plain-language missing-package report (Phase 4 item 26). */
function missingPackagesFromLog(log: string): string[] {
  const missing = new Set<string>();
  for (const m of log.matchAll(/File `([^']+\.sty)' not found/g)) missing.add(m[1]!);
  return [...missing];
}

async function templateCommand(args: CliArgs): Promise<number> {
  const sub = args.file ?? "";
  if (sub === "add") {
    const src = resolve(args.target ?? "");
    if (!src || !existsSync(src)) {
      console.error("template add: missing <file.zip | file.cls> — see usage");
      return 2;
    }
    // the positional after "add" lands in args.target (next --flag-free slot)
    const bytes = readFileSync(src);
    // assemble a zip from bare .cls/.sty/.bst inputs; a sample .tex travels along
    let zipBytes: Uint8Array = bytes;
    if (!src.toLowerCase().endsWith(".zip")) {
      const inputs = [{ name: baseName(src), data: bytes }];
      // --sample carries the publisher's sample .tex (Phase 4 items 21/25:
      // detection and the kept preamble come from it)
      if (args.sample && existsSync(resolve(args.sample))) {
        inputs.push({ name: baseName(args.sample), data: readFileSync(resolve(args.sample)) });
      }
      zipBytes = buildTemplateZip(inputs);
    }
    let result;
    try {
      result = importTemplateZip(zipBytes, args.name ?? undefined);
    } catch (e) {
      console.error(`template add failed: ${e instanceof Error ? e.message : String(e)}`);
      return 4;
    }
    const { profile, files } = result;
    const dir = join(templateStoreRoot(), profile.id);
    mkDirSync(join(dir, "files"), { recursive: true });
    writeFileSync(join(dir, "template.json"), JSON.stringify(profile, null, 2) + "\n");
    for (const f of files) {
      writeFileSync(join(dir, "files", baseName(f.name)), f.bytes);
    }
    // trial compile (Phase 4 item 26) when the sample has a document body —
    // run before any output so both the human text and the JSON carry it
    const sample = files.find((f) => f.role === "sample");
    let trialSummary: { ran: boolean; ok: boolean; missingPackages: string[] } | null = null;
    if (sample && /\\begin\{document\}/.test(new TextDecoder().decode(sample.bytes))) {
      const trialDir = mkdtempSync(join(tmpdir(), "omnitex-trial-"));
      try {
        for (const f of files) {
          copyFileSync(join(dir, "files", baseName(f.name)), join(trialDir, baseName(f.name)));
        }
        const res = await compileCheck(trialDir, baseName(sample.name));
        trialSummary = { ran: res.ran, ok: res.ok, missingPackages: missingPackagesFromLog(res.logTail) };
      } finally {
        rmSync(trialDir, { recursive: true, force: true });
      }
    }
    if (args.json) {
      // machine-readable profile for the desktop review screen (Phase 4 item 24)
      console.log("OMNITEX_JSON_BEGIN");
      console.log(JSON.stringify({
        command: "template-add",
        id: profile.id,
        storeDir: dir,
        profile,
        trialCompile: trialSummary,
      }));
      console.log("OMNITEX_JSON_END");
      return 0;
    }
    console.log(`Imported template "${profile.name}" (id: ${profile.id}, family: ${profile.family})`);
    console.log(`  class:    ${profile.documentclass}`);
    console.log(`  engine:   ${profile.engine}`);
    console.log(`  refs:     ${profile.bibliography}${profile.bstFile ? ` (${profile.bstFile})` : ""}${profile.classSetsBibliographystyle ? " — the class sets \\bibliographystyle itself" : ""}`);
    console.log(`  files:    ${profile.files.length} kept, ${profile.rejected.length} rejected`);
    for (const r of profile.rejected) console.log(`    rejected: ${r.name} — ${r.reason}`);
    for (const m of profile.mappings) {
      console.log(`  ${m.status === "mapped" ? "mapped  " : "FLAGGED "} ${m.slot.padEnd(12)} ← ${m.source}`);
    }
    if (trialSummary?.ran) {
      const missing = trialSummary.missingPackages;
      if (trialSummary.ok) {
        console.log("  trial compile: OK — the sample compiles with your TeX installation.");
      } else if (missing.length > 0) {
        console.log("  trial compile: the sample needs LaTeX packages you do not have yet:");
        for (const p of missing) console.log(`    - ${p} (install with your TeX distribution, e.g. tlmgr install ${p.replace(/\.sty$/, "")})`);
      } else {
        console.log("  trial compile: the sample itself did not compile (missing figures or data it references) — conversion still works.");
      }
    } else if (trialSummary) {
      console.log("  trial compile: skipped — no TeX engine found; install one to preview.");
    }
    return 0;
  }
  if (sub === "list") {
    const root = templateStoreRoot();
    if (!existsSync(root)) {
      console.log("No user templates imported yet — see: omnitex template add <file.zip>");
      return 0;
    }
    for (const id of readdirSync(root).sort()) {
      const profilePath = join(root, id, "template.json");
      if (!existsSync(profilePath)) continue;
      const p = readStoreProfile(join(root, id));
      console.log(`${id.padEnd(24)} ${p.name}  [${p.family}, ${p.engine}, ${p.bibliography}]  files: ${p.files.length}`);
    }
    return 0;
  }
  if (sub === "remove") {
    const id = args.target ?? args.name ?? "";
    const dir = join(templateStoreRoot(), id);
    if (!id || !existsSync(join(dir, "template.json"))) {
      console.error(`template remove: unknown template "${id}"`);
      return 2;
    }
    rmSync(dir, { recursive: true, force: true });
    console.log(`Removed template "${id}".`);
    return 0;
  }
  console.error(usage());
  return 2;
}
