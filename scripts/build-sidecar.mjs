/**
 * Build the offline `omnitex-cli` sidecar binary that the Tauri shell spawns.
 *
 * The TypeScript core is bundled into a single self-contained Node binary with
 * @yao-pkg/pkg, named for the host target triple (or OMNITEX_SIDECAR_TRIPLE —
 * the release CI sets it on the macOS Intel cross-compile leg):
 *
 *   x86_64-pc-windows-msvc.exe   ← node20-win-x64
 *   aarch64-apple-darwin         ← node20-macos-arm64
 *   x86_64-apple-darwin          ← node20-macos-x64
 *   x86_64-unknown-linux-gnu     ← node20-linux-x64
 *
 * The binary keeps the core's zero-network guarantee: it is the same CLI,
 * simply frozen with its runtime.
 */
import { execSync } from "node:child_process";
import { mkdirSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = join(ROOT, "src-tauri", "binaries");

const TRIPLES = {
  "x86_64-pc-windows-msvc": { pkg: "node20-win-x64", ext: ".exe" },
  "aarch64-apple-darwin": { pkg: "node20-macos-arm64", ext: "" },
  "x86_64-apple-darwin": { pkg: "node20-macos-x64", ext: "" },
  "x86_64-unknown-linux-gnu": { pkg: "node20-linux-x64", ext: "" },
};

function hostTriple() {
  const win = process.platform === "win32";
  const mac = process.platform === "darwin";
  const arm = process.arch === "arm64";
  if (win) return "x86_64-pc-windows-msvc";
  if (mac) return arm ? "aarch64-apple-darwin" : "x86_64-apple-darwin";
  return "x86_64-unknown-linux-gnu";
}

const triple = process.env.OMNITEX_SIDECAR_TRIPLE || hostTriple();
const spec = TRIPLES[triple];
if (!spec) {
  console.error(`Unknown sidecar triple: ${triple}`);
  process.exit(1);
}

// dist/ must exist — the tauri build runs `npm run build` first via
// beforeBuildCommand, but keep a clear error for direct invocations.
const entry = join(ROOT, "dist", "cli", "omnitex.js");
if (!existsSync(entry)) {
  console.error("dist/cli/omnitex.js not found — run `npm run build` first.");
  process.exit(1);
}

mkdirSync(OUT_DIR, { recursive: true });
const out = join(OUT_DIR, `omnitex-cli-${triple}${spec.ext}`);
// shell invocation (not execFileSync) because Windows cannot spawn .cmd
// files without a shell (Node's CVE-2024-27980 mitigation).
execSync(
  `npx @yao-pkg/pkg "${entry}" --target ${spec.pkg} --output "${out}" --compress GZip`,
  { stdio: "inherit", cwd: ROOT, shell: true },
);

if (!existsSync(out) || statSync(out).size < 1_000_000) {
  console.error(`Sidecar missing or suspiciously small: ${out}`);
  process.exit(1);
}
console.log(`sidecar ready: ${out} (${Math.round(statSync(out).size / 1e6)} MB)`);
