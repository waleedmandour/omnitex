/**
 * Optional compile check (R8.10.5): run a local LaTeX engine on the exported
 * project. Detects tectonic / latexmk / pdflatex on PATH; never downloads
 * anything; 120 s timeout; -no-shell-escape semantics (tectonic is
 * sandboxed by design, latexmk gets -no-shell-escape).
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

const ENGINES: Array<{ name: string; args: (entry: string) => string[] }> = [
  { name: "tectonic", args: (entry) => [entry, "--keep-logs", "--print"] },
  { name: "latexmk", args: (entry) => ["-interaction=nonstopmode", "-no-shell-escape", entry] },
  { name: "pdflatex", args: (entry) => ["-interaction=nonstopmode", "-no-shell-escape", entry] },
];

export function detectEngine(): string | null {
  for (const e of ENGINES) {
    if (engineOnPath(e.name)) return e.name;
  }
  return null;
}

function engineOnPath(name: string): boolean {
  const path = process.env.PATH ?? "";
  for (const dir of path.split(":")) {
    if (!dir) continue;
    try {
      if (existsSync(join(dir, name))) return true;
    } catch {
      // PATH entries may not exist
    }
  }
  return false;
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
  const args = spec.args(entry);
  try {
    const proc = spawn(engine, args, { stdio: ["ignore", "pipe", "pipe"], timeout: 120_000, cwd: dir });
    let log = "";
    proc.stdout?.on("data", (d: Buffer) => (log += d.toString()));
    proc.stderr?.on("data", (d: Buffer) => (log += d.toString()));
    const code = await new Promise<number | null>((resolve) => {
      proc.on("error", () => resolve(-1));
      proc.on("close", (c) => resolve(c));
    });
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
