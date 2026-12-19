# docs/plan/phase-1.md — Core engine (DONE in v0.1)

Brief §9 Phase 1 mapped to what exists. The desktop shell is the deferred
part; everything else shipped.

| Brief task | Status | Where |
| --- | --- | --- |
| Open flow: magic bytes, preflight, report UI data | ✅ CLI `preflight` + report JSON/HTML | src/core/preflight, src/export/pack.ts |
| Convert flow: parse → structure → render → lint → export | ✅ end-to-end | src/core/parser.ts → pipeline.ts → render → targets/lint → export |
| Verify flow (side-by-side) | CLI `--compile-check` (tectonic/latexmk/pdflatex, 120 s, no shell escape); PDF-side-by-side UI deferred to v0.3 | src/export/compile-check.ts |
| Math subsystem (OMML→LaTeX, placeholder path) | ✅ | src/core/math |
| Figures, tables, footnotes, structure recovery | ✅ | src/core/images, tables, parser.ts, structure/* |
| Export: reproducible ZIP, report, lock, README_FIRST | ✅ byte-identical (CI job) | src/export/pack.ts |
| Desktop shell (Tauri) | ❌ deferred → v0.3 (ADR-0004) | — |

## Tauri shell spec (for v0.3)

- `src-tauri/tauri.conf.json`: CSP `default-src 'self'; connect-src ipc: http://ipc.localhost` (E2 — these are Tauri's IPC schemes, not network); no HTTP or updater plugin in the default build; cargo-deny ban list for network crates; runtime egress test in CI [P10].
- Screens: Open (preflight report) → Citation review (per-family tables, per-occurrence override) → Placeholders (cards with What/Why/Where/To fix from the report) → Verify (PDF vs Word side-by-side) → Export.
- All screens consume the headless core's JSON outputs; no conversion logic in the shell.
