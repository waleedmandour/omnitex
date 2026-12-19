# UI plan — OmniTeX desktop shell (v0.1 pre-release)

## Goal

An intuitive three-step wizard that wraps the offline CLI core. The core is
DOM-free TypeScript (AGENTS.md invariant 3), so the desktop app is a thin
Tauri 2 shell: the UI runs in the webview, Rust commands spawn the
`omnitex-cli` **sidecar** binary (built from `dist/cli/omnitex.js` with
@yao-pkg/pkg), and the UI renders its JSON. No logic lives in the shell —
CLI and desktop stay one engine, one test suite.

## Flow: Open → Review → Export

1. **Open** — drag-and-drop or native file picker (.docx only, enforced).
   The file stays on disk; nothing is copied or uploaded.
2. **Review** — `preflight --json` renders as plain-language findings
   (info/watch/action chips with "I'll do this" / "In Word you can…" copy),
   plus the low/medium/high forecast. Below: a target grid of the seven
   journal adapters with *class bundled* / *bring-your-own class* chips and
   one-line notes; selecting one shows the full guidance (e.g. "import
   sn-jnl.cls from the author pack; a standalone preview compiles meanwhile").
   An optional checkbox runs the local compile check.
3. **Export** — `convert --json` result renders as four stat cards
   (citation records, placeholders, edited citations, lint findings) with
   one-line explainers of what each number means. Actions: Open output
   folder, Open conversion report, and a collapsible Overleaf upload guide.
   The citation table lists rebuilt refs.bib entries with per-item
   confidence and edited flags.

Default output folder: `~/OmniTeX-Output/<manuscript>-<target>/` so repeated
conversions are predictable and the lock file stays next to the source.

## Design language

Same identity as waleedmandour.org: navy `#0A1C3C → #2C5AA0` header band,
gold `#C9A227` accent, rounded-16 cards, soft shadows, Segoe UI/system font,
green "Zero network" chip in the header. Left-aligned copy, no fake progress
bars — the spinner is honest ("Converting offline…") because the CLI runs in
one shot.

## Error handling

Sidecar failures (exit code ≠ 0) surface the last six stdout/stderr lines in
a monospace error bar — the same text the CLI would print, never swallowed.
Unknown states degrade to the error bar, never to silent success.

## Deliberate v0.1 scope cuts

- English-only UI text (the site carries the bilingual experience; app
  translations follow in v0.2).
- No per-placeholder override UI (roadmap v0.3): the conversion report HTML
  is the review surface for now — the app links straight to it.
- No in-app compile log viewer: the compile check result is surfaced in the
  CLI output tail on failure.

## Packaging

- Sidecar: `scripts/build-sidecar.mjs` → `src-tauri/binaries/omnitex-cli-<triple>`
  per platform (win-x64, macos-arm64, macos-x64 for the cross-compile leg,
  linux-x64). Tauri `bundle.externalBin` picks the matching one per target.
- Installers: NSIS `.exe` + WiX `.msi` (Windows), `.dmg` (macOS arm64 + x86),
  `.deb` + `.AppImage` (Linux) — all from one `tauri build` per platform,
  triggered by pushing a `v*` tag (`.github/workflows/release.yml`; tag shape
  decides stable vs pre-release, same rule as ScholarScribe).
- Icons: generated once from `assets/omnitex-icon.svg` by
  `scripts/build-icons.mjs` (Tauri PNG set + `icon.ico` + `icon.icns`).
