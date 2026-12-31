/**
 * Offline PDF creation (--pdf) and the CI-oriented compile check (--compile-check).
 *
 * --pdf (desktop app / researcher path, R8.12): strict zero-network. The app
 * bundles the tectonic engine (Tauri externalBin) and a curated TeX bundle
 * tar (Tauri resource). The engine is used ONLY when its local bundle file is
 * present — a bare tectonic on PATH would download its bundle from the
 * internet, which contradicts the privacy promise, so that combination is
 * skipped with a clear message. latexmk/pdflatex from a local TeX
 * distribution are allowed (they cannot fetch anything).
 *
 * --compile-check (CI path, R8.10.5): unchanged semantics — PATH engines,
 * network available, 120 s timeout. CI compiles every target this way.
 */

import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface CompileResult {
  ran: boolean;
  engine: string | null;
  ok: boolean;
  logTail: string;
  pdfBytes: number | null;
}

export interface PdfResult {
  attempted: boolean;
  ok: boolean;
  engine: string | null;
  path: string | null;
  bytes: number | null;
  message: string;
  logTail: string;
}

const PATH_SEP = process.platform === "win32" ? ";" : ":";
const EXE = process.platform === "win32" ? ".exe" : "";

function readPdfBytes(path: string): number | null {
  try {
    return readFileSync(path).length;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------ PATH lookup -- */

function engineOnPath(name: string): string | null {
  const path = process.env.PATH ?? "";
  for (const dir of path.split(PATH_SEP)) {
    if (!dir) continue;
    try {
      const withExe = join(dir, name + EXE);
      if (existsSync(withExe)) return withExe;
      const bare = join(dir, name);
      if (existsSync(bare)) return bare;
    } catch {
      // PATH entries may not exist
    }
  }
  return null;
}

/** Walk a few plausible sibling directories of a bundled binary. */
function candidateDirs(anchor: string): string[] {
  const dir = join(anchor, "..");
  return [
    dir,
    join(dir, "resources"),
    join(dir, "Resources"),
    join(dir, "..", "resources"),
    join(dir, "..", "Resources"),
    // deb/AppImage resource layouts (Tauri v2): /usr/lib/<productName>
    join(dir, "..", "lib", "OmniTeX"),
    join(dir, "..", "lib", "com.waleedmandour.omnitex"),
    join(dir, "..", "lib"),
  ];
}

function firstExisting(paths: Array<string | undefined>): string | null {
  for (const p of paths) {
    if (p && existsSync(p)) return p;
  }
  return null;
}

export interface BundledEngine {
  engine: string;
  enginePath: string;
  bundlePath: string | null;
}

/**
 * Resolve the offline PDF engine:
 *   1. OMNITEX_TECTONIC env (set by the Tauri shell / CI) + OMNITEX_BUNDLE;
 *   2. a tectonic-* sibling of this executable (sidecar layout — the shell
 *      and the engine are installed in the same directory);
 *   3. tectonic / latexmk / pdflatex on PATH — tectonic only with a resolvable
 *      local bundle, the classic engines unconditionally.
 * Returns null (with a reason) when no offline-capable engine is found.
 */
export function resolveOfflineEngine(opts: { tectonic?: string | undefined; bundle?: string | undefined } = {}): {
  engine: BundledEngine | null;
  reason: string;
} {
  // 0. explicit paths from the caller (the desktop shell passes the bundled
  //    engine and resource bundle by absolute path)
  if (opts.tectonic && existsSync(opts.tectonic)) {
    const bundle = firstExisting([
      opts.bundle,
      process.env.OMNITEX_BUNDLE,
      ...candidateDirs(opts.tectonic).map((d) => join(d, "bundle.tar")),
    ]);
    if (bundle) return { engine: { engine: "tectonic", enginePath: opts.tectonic, bundlePath: bundle }, reason: "" };
  }
  // 1. explicit env (CI smoke tests)
  const envEngine = process.env.OMNITEX_TECTONIC;
  if (envEngine && existsSync(envEngine)) {
    const bundle = firstExisting([
      process.env.OMNITEX_BUNDLE,
      ...candidateDirs(envEngine).map((d) => join(d, "bundle.tar")),
    ]);
    if (bundle) return { engine: { engine: "tectonic", enginePath: envEngine, bundlePath: bundle }, reason: "" };
  }
  // 2. sibling of this executable (sidecar layout)
  try {
    const exeDir = join(process.execPath, "..");
    const entries = existsSync(exeDir) ? readdirSync(exeDir) : [];
    const sibling = entries.find((f) => f.startsWith("tectonic") && f !== "tectonic.tar.gz");
    if (sibling) {
      const enginePath = join(exeDir, sibling);
      const bundle = firstExisting([
        process.env.OMNITEX_BUNDLE,
        ...candidateDirs(enginePath).map((d) => join(d, "bundle.tar")),
      ]);
      if (bundle) return { engine: { engine: "tectonic", enginePath, bundlePath: bundle }, reason: "" };
    }
  } catch {
    // execPath dir unreadable — fall through
  }
  // 3. PATH engines
  const pathTectonic = engineOnPath("tectonic");
  if (pathTectonic) {
    const bundle = firstExisting([
      process.env.OMNITEX_BUNDLE,
      ...candidateDirs(pathTectonic).map((d) => join(d, "bundle.tar")),
    ]);
    if (bundle) return { engine: { engine: "tectonic", enginePath: pathTectonic, bundlePath: bundle }, reason: "" };
    return {
      engine: null,
      reason:
        "tectonic was found on PATH but no local bundle file is available — using it would download TeX packages from the internet, which OmniTeX never does",
    };
  }
  for (const name of ["latexmk", "pdflatex"]) {
    const p = engineOnPath(name);
    if (p) return { engine: { engine: name, enginePath: p, bundlePath: null }, reason: "" };
  }
  return { engine: null, reason: "no offline LaTeX engine available (the app ships one next to its own binary)" };
}

/** Run the resolved engine on `entry` inside `dir`. 300 s hard timeout —
 *  the very first run unpacks the bundle cache, which is slow on old disks. */
async function runEngine(dir: string, entry: string, eng: BundledEngine, timeoutMs: number): Promise<CompileResult> {
  const args =
    eng.engine === "tectonic"
      ? ["--bundle", eng.bundlePath!, entry]
      : ["-interaction=nonstopmode", "-no-shell-escape", entry];
  try {
    const proc = spawn(eng.enginePath, args, {
      stdio: ["ignore", "pipe", "pipe"],
      timeout: timeoutMs,
      cwd: dir,
      windowsHide: true,
    });
    let log = "";
    proc.stdout?.on("data", (d: Buffer) => (log += d.toString()));
    proc.stderr?.on("data", (d: Buffer) => (log += d.toString()));
    const code = await new Promise<number | null>((resolve) => {
      proc.on("error", () => resolve(-1));
      proc.on("close", (c) => resolve(c));
    });
    const pdfPath = join(dir, entry.replace(/\.tex$/, "") + ".pdf");
    const pdfBytes = readPdfBytes(pdfPath);
    return {
      ran: true,
      engine: eng.engine,
      ok: code === 0 && pdfBytes !== null,
      logTail: log.slice(-4000),
      pdfBytes,
    };
  } catch (e) {
    return { ran: true, engine: eng.engine, ok: false, logTail: `spawn failed: ${String(e)}`, pdfBytes: null };
  }
}

/** Create the PDF preview inside the exported project (strictly offline). */
export async function createPdf(
  dir: string,
  entry = "main.tex",
  opts: { tectonic?: string | undefined; bundle?: string | undefined } = {},
): Promise<PdfResult> {
  const { engine, reason } = resolveOfflineEngine(opts);
  if (!engine) {
    return {
      attempted: false,
      ok: false,
      engine: null,
      path: null,
      bytes: null,
      message: `${reason.charAt(0).toUpperCase()}${reason.slice(1)}. Your LaTeX files and ZIP are complete; upload the ZIP to Overleaf to compile in the cloud.`,
      logTail: "",
    };
  }
  const result = await runEngine(dir, entry, engine, 300_000);
  const pdfPath = join(dir, entry.replace(/\.tex$/, "") + ".pdf");
  if (!result.ok) {
    return {
      attempted: true,
      ok: false,
      engine: engine.engine,
      path: null,
      bytes: null,
      message: `The ${engine.engine} engine could not build the PDF — your LaTeX files and ZIP are unaffected. Details below.`,
      logTail: result.logTail,
    };
  }
  return {
    attempted: true,
    ok: true,
    engine: engine.engine,
    path: pdfPath,
    bytes: result.pdfBytes,
    message: `PDF preview created with the bundled ${engine.engine} engine.`,
    logTail: "",
  };
}

/* ------------------------------------------------- CI compile check (as-is) -- */

const ENGINES: Array<{ name: string; args: (entry: string) => string[] }> = [
  { name: "tectonic", args: (entry) => [entry, "--keep-logs", "--print"] },
  { name: "latexmk", args: (entry) => ["-interaction=nonstopmode", "-no-shell-escape", entry] },
  { name: "pdflatex", args: (entry) => ["-interaction=nonstopmode", "-no-shell-escape", entry] },
];

/** True when the entry uses \\bibliography — plain pdflatex then needs a
 *  bibtex + two re-run cycle or the references stay empty (Phase 5 item 31:
 *  the old fallback ran pdflatex once, without bibtex). */
export function needsBibtexCycle(entryText: string): boolean {
  return /\\bibliography\s*\{|\\nobibliography\s*\{/.test(entryText);
}

/** The pdflatex command sequence for one compile: pass → bibtex → pass ×2. */
export function pdflatexSequence(entryText: string, entry: string): Array<{ cmd: string; args: string[] }> {
  const base = ["-interaction=nonstopmode", "-no-shell-escape", entry];
  if (!needsBibtexCycle(entryText)) return [{ cmd: "pdflatex", args: base }];
  const aux = entry.replace(/\.tex$/, ".aux");
  return [
    { cmd: "pdflatex", args: base },
    { cmd: "bibtex", args: [aux] },
    { cmd: "pdflatex", args: base },
    { cmd: "pdflatex", args: base },
  ];
}

export function detectEngine(): string | null {
  for (const e of ENGINES) {
    if (engineOnPath(e.name)) return e.name;
  }
  return null;
}

/** Write files to dir first (caller), then compile. 120 s hard timeout.
 *  entry defaults to main.tex; bring-your-own targets pass preview-main.tex
 *  (main.tex references a class the author must import first). */
export async function compileCheck(dir: string, entry = "main.tex"): Promise<CompileResult> {
  const engine = detectEngine();
  if (!engine) {
    return { ran: false, engine: null, ok: false, logTail: "no LaTeX engine found on PATH (tectonic / latexmk / pdflatex)", pdfBytes: null };
  }
  const spec = ENGINES.find((e) => e.name === engine)!;
  const entryText = (() => {
    try {
      return readFileSync(join(dir, entry), "utf-8");
    } catch {
      return "";
    }
  })();
  // latexmk runs bibtex itself; plain pdflatex needs the explicit cycle
  const commands =
    engine === "pdflatex"
      ? pdflatexSequence(entryText, entry)
      : [{ cmd: engine, args: spec.args(entry) }];
  try {
    let log = "";
    let code: number | null = 0;
    for (const step of commands) {
      const proc = spawn(step.cmd, step.args, { stdio: ["ignore", "pipe", "pipe"], timeout: 120_000, cwd: dir });
      proc.stdout?.on("data", (d: Buffer) => (log += d.toString()));
      proc.stderr?.on("data", (d: Buffer) => (log += d.toString()));
      code = await new Promise<number | null>((resolve) => {
        proc.on("error", () => resolve(-1));
        proc.on("close", (c) => resolve(c));
      });
      if (code !== 0) break;
    }
    const pdf = listPdf(dir);
    const ok = code === 0 && pdf !== null;
    return {
      ran: true,
      engine,
      ok,
      logTail: log.slice(-4000),
      pdfBytes: pdf ? pdf.length : null,
    };
  } catch (e) {
    return { ran: true, engine, ok: false, logTail: `spawn failed: ${String(e)}`, pdfBytes: null };
  }
}

function listPdf(dir: string): Buffer | null {
  try {
    for (const f of readdirSync(dir)) {
      if (f.endsWith(".pdf")) {
        return readFileSync(join(dir, f));
      }
    }
  } catch {
    // ignore
  }
  return null;
}
