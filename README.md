# OmniTeX

**Convert Word (.docx) manuscripts into submission-ready LaTeX for journal templates — offline, deterministically, with a full conversion ledger.**

> OmniTeX is a clean-room implementation of the *GalleyTeX Desktop* build brief
> (Part 2, §8–§9, 19 Dec 2026, by **Waleed Mandour**). The brief describes an
> upstream JavaScript project (v0.4.0, © Li Zhou) that could not be located
> publicly when this repository was created (see `docs/AUDIT.md` and
> `docs/ADR/0001-clean-room.md`); the upstream's ideas — and the brief's
> requirements — are credited here. Nothing was copied from upstream code.

[![CI](https://github.com/waleedmandour/omnitex/actions/workflows/ci.yml/badge.svg)](https://github.com/waleedmandour/omnitex/actions/workflows/ci.yml) [![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25427037.svg)](https://doi.org/10.5281/zenodo.25427037)

## Why OmniTeX

Word manuscripts hide structure in styles, field codes, plugin payloads and
numbering XML. OmniTeX reads all of it — safely — and produces LaTeX that
compiles, plus a **conversion report** that tells you exactly what was
converted, what became a placeholder, and why.

- **Privacy first.** Zero network by default: no Crossref lookups, no AI, no
  telemetry. Your manuscript never leaves the machine.
- **Safety first.** A bounded ZIP/XML reader (declared-size and ratio bomb
  checks, no DTDs, no external entities, depth/node caps) protects against
  crafted documents. Macro-enabled files are opened read-only and `vbaProject.bin`
  is never parsed.
- **Reproducible exports.** The same `.docx` produces byte-identical ZIPs —
  sorted entries, fixed timestamps, one pinned compressor, canonical JSON
  (property-tested in CI).
- **Honest by design.** Anything uncertain becomes a ⟦placeholder⟧ or a
  review row in the ledger — never silent data loss, never invented content.

## Quick start

```bash
git clone https://github.com/waleedmandour/omnitex.git
cd omnitex
npm install && npm run build
node dist/cli/omnitex.js convert examples/hello-manuscript.docx \
  --target generic-article --out build/demo --compile-check
```

You get:

```
build/demo/
  hello-manuscript-generic-article.zip   ← upload this to Overleaf
  project/main.tex                       ← the manuscript
  project/refs.bib                       ← references rebuilt from citation records
  project/figures/                       ← images, metadata stripped
  project/originals/                     ← original bytes of anything transformed
  project/omnitex.lock.json              ← stable cite keys (keep with the source)
  project/conversion-report.html         ← open first: placeholders, findings, ledger
  project/README_FIRST.txt               ← en / 中文 / العربية
```

`--compile-check` runs a local LaTeX engine (tectonic / latexmk / pdflatex) on
the output — the example converts and compiles cleanly.

## Desktop app (v0.1)

The same engine ships as a desktop app: a Tauri 2 shell (`src-tauri/`,
`app/`) around the offline `omnitex-cli` sidecar — Open a .docx, read the
pre-flight report in plain language, pick one of the seven journal targets,
export the reproducible ZIP + conversion report — and, with **Create a PDF
preview** (on by default), compile a `main.pdf` of the manuscript offline via a
bundled tectonic engine + curated TeX bundle (~60 MB inside every installer;
see [docs/UI_PLAN.md](docs/UI_PLAN.md) and the [bundle release](https://github.com/waleedmandour/omnitex/releases/tag/bundle-v1)).
The UI plan and packaging notes live in [docs/UI_PLAN.md](docs/UI_PLAN.md).

```
npm ci                 # deps (includes @tauri-apps/cli and @yao-pkg/pkg)
npm run build          # compile the TypeScript core
npm run sidecar        # freeze dist/cli into src-tauri/binaries/omnitex-cli-<triple>
npm run app            # dev shell  (requires Rust + platform webkit deps)
npm run app:build      # installers: .exe/.msi (win), .dmg (macOS), .deb/.AppImage (linux)
```

Releases are automated: push a `v*` tag and
[.github/workflows/release.yml](.github/workflows/release.yml) builds
Windows (.exe + .msi), macOS Apple Silicon and Intel (.dmg), and Linux
(.deb + .AppImage), uploading them to the GitHub Release. A suffix such as
`v0.1.0-pre` publishes a pre-release; the current stable release is
[v0.1.0](https://github.com/waleedmandour/omnitex/releases/tag/v0.1.0).

### CLI

```
omnitex convert <file.docx> --target <id> [--out DIR] [--zip] [--compile-check] [--pdf] [--lock FILE]
omnitex preflight <file.docx> [--json]
omnitex targets
```

Exit codes: `0` success · `2` usage · `3` package error · `4` conversion error.

### Targets (R8.8)

| id | Publisher | Engine | Class |
| --- | --- | --- | --- |
| `generic-article` | journal-agnostic | pdflatex | bundled (article) |
| `acmart` | ACM | XeLaTeX | bundled (LPPL 1.3c) |
| `elsarticle` | Elsevier | pdflatex | bundled (LPPL 1.3) |
| `sn-jnl` | Springer Nature | pdflatex | bring-your-own (E7) |
| `interact` | Taylor & Francis | pdflatex | bring-your-own only (E6) |
| `lre` | Springer Nature — *Language Resources and Evaluation* | pdflatex | bring-your-own (sn-jnl + `sn-apa` APA 7 references) |
| `softwarex` | Elsevier — *SoftwareX* | pdflatex | bundled (elsarticle, authoryear; `\journal{SoftwareX}` emitted) |

Bring-your-own targets (sn-jnl, lre, interact) ship a `preview-main.tex`
(same content, generic layout) that compiles standalone, plus lint rule L040,
until you import the journal's class file — **in CI only their PREVIEW is
compiled, not main.tex** (the class is not in the repo). Bundled targets
(generic-article, elsarticle, acmart, softwarex) compile main.tex with
tectonic, and a separate CI job compiles the stress manuscript with real
pdflatex/xelatex + bibtex and compares the Word text against the PDF text. Manifests live in
`targets/*.manifest.json`; class-specific front-matter macros (`\author[]`,
`\affiliation[...]{organization=...}`, `\corref`/`\ead`, `\keywords`) are
emitted per publisher's documentation. Journal-specific metadata OmniTeX cannot
know (e.g. SoftwareX's "Current code version" block) is emitted as clearly
marked author-action comments — never invented.

## What converts today (v0.1)

- **Citations (R8.4):** Mendeley Cite (sdt payload), Mendeley legacy
  (`CSL_CITATION`), Zotero (`ZOTERO_ITEM`), EndNote (`EN.CITE`, best effort),
  Word sources (`customXml/item*.xml`), and typed `[n]` / author–year text
  linked against a parsed reference list (IEEE/APA/Vancouver/Elsevier rules +
  verbatim fallback). Identity merging (DOI → PMID → arXiv → ISBN → text),
  deterministic cite keys, `refs.bib` emission, edited-citation review rows.
- **Structure (R8.3):** heading styles (en/zh/ar names) → sections, bold-line
  promotion with review flags, typed-number stripping, front matter (title,
  authors with particles, affiliations with en/zh/ar country table, abstract,
  keywords, article type, corresponding author), declarations
  (funding/acknowledgements/COI/ethics/data, en/zh/ar), tracked changes to the
  final view, comment removal with ledger rows.
- **Math (R8.5):** OMML → LaTeX (fractions, scripts, radicals, n-ary with
  limits, matrices, equation arrays, delimiters, accents, bars, boxes,
  group characters, math-alphanumeric fonts, Greek, operators). Legacy
  OLE equations (MathType/Equation Editor) become placeholders with the
  original preview preserved in `originals/`.
- **Figures (R8.6):** PNG/JPEG pass byte-identical after metadata stripping,
  BMP → PNG, EMF/WMF/SVG/TIFF/GIF → placeholder + original; extents →
  `width=<fraction>\linewidth` (3 decimals), `srcRect` → `trim`, rotation →
  `angle`.
- **Tables (R8.7):** booktabs by default, `xltabular` for long tables,
  `\multicolumn`/`\multirow`, `p{…}` column fractions, nested tables flattened
  with ledger rows.
- **Export (R8.11):** deterministic ZIP, `main.tex`, `refs.bib`, conversion
  report (JSON + HTML), `omnitex.lock.json`, `latexmkrc`, trilingual
  `README_FIRST.txt`.

## What's deferred

See [ROADMAP.md](ROADMAP.md) for the honest list: MTEF/OLE equation decoding,
chart/diagram conversion, PDF figure embedding, verification of the untouched
brief sections (§10–§15 were not part of the uploaded plan), and the review
screens for user-imported templates (the CLI + desktop import path shipped in
v0.1).

## Development

```bash
npm test          # unit + property suites (determinism, monotonicity, derivation)
npm run lint      # eslint (type-aware; core is DOM-free and non-determinism-free by rule)
npm run typecheck # strict TS for src and tests
```

The example document in `examples/` is generated by the test suite
(`tests/unit/pipeline.test.ts`) from the synthetic builder in
`tests/helpers/docx-builder.ts` — no real manuscripts are committed.

## Repository map

```
src/core/ooxml/     safe ZIP + XML + package reader (R8.1)
src/core/fields/    field state machine + payload guards (R8.4.1–2)
src/core/citations/ extractors, identity, cite keys, refs.bib (R8.4)
src/core/structure/ names, countries, headings, front matter (R8.3)
src/core/math/      OMML → LaTeX (R8.5)
src/core/images/    metadata stripping, BMP→PNG, geometry (R8.6)
src/core/tables/    grid → booktabs/xltabular (R8.7)
src/core/parser.ts  document.xml → IR (R8.3.11)
src/core/pipeline.ts manuscript assembly
src/core/render/    escaping + renderer (Appendix C substitute)
src/core/targets/   manifests, adapters, lint rules (R8.8)
src/core/preflight/ scanner + weights + forecast (R8.2)
src/export/         reproducible pack, report, compile check (R8.11)
docs/               AUDIT, ADRs, plans, metrics
```

## Cite

If OmniTeX is useful to your research, please cite it:

> Waleed Mandour. (2026). *OmniTeX: Word (.docx) to submission-ready LaTeX*
> (Version v0.1.0) [Computer software]. Zenodo.
> <https://doi.org/10.5281/zenodo.25427037>

BibTeX:

```bibtex
@software{Mandour_2026_OmniTeX,
  author    = {Mandour, Waleed},
  title     = {OmniTeX: Word (.docx) to submission-ready LaTeX},
  year      = {2026},
  version   = {v0.1.0},
  publisher = {Zenodo},
  doi       = {10.5281/zenodo.25427037},
  url       = {https://doi.org/10.5281/zenodo.25427037}
}
```

## Licence

MIT — see [LICENSE](LICENSE). Bundled upstream class files (acmart, elsarticle)
carry their own LPPL licence headers; `THIRD_PARTY_NOTICES.md` documents them
and the bring-your-own policy for sn-jnl/interact.

## Acknowledgements

- **Waleed Mandour** — author of the GalleyTeX Desktop build brief this
  project implements.
- The described upstream project (© Li Zhou) — credited for the original
  ideas; not present in this codebase.
