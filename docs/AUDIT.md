# AUDIT — what the brief said, what this repository does, and what it does not

Audited: 2026-12-19 · Scope: GalleyTeX Desktop build brief, Part 2 (§8–§9 and
appendices as received) vs. this repository at v0.1.0.

## 1. Input materials and their gaps

The uploaded brief is **Part 2 only** ("§8–§15 and appendices"). The received
text contains:

- ✅ §8 Functional specification (R8.1–R8.11)
- ✅ §9 Phases 0–6
- ✅ Errata E1–E16 (inline, referenced throughout)
- ❌ §10–§15 (metrics, security, signing, docs, operator inputs, release
  checklist) — **not present in the upload**
- ❌ Appendices A–D (research status, schema, escaping rules, gate report
  template) — **not present in the upload**

Where §8–§9 reference the missing sections, this repository implements the
requirement from the inline text and records the substitution:

| Brief reference | Missing content | What this repo does |
| --- | --- | --- |
| Appendix B (schema) | citation→bibtex field mapping | defined in `src/core/citations/csl.ts`, pinned by tests |
| Appendix C (escaping rules) | full TeX escape/smart-quote table | defined in `src/core/render/escape.ts`, documented as the Appendix C substitute, pinned by tests |
| Appendix D (gate report template) | gate report format | CI + conversion report cover the substance; template deferred [P10] |
| §10–§12, §15 | metrics, security, signing, operator inputs | tracked as deferred in ROADMAP.md with [P10] markers |

## 2. The upstream repository (E1)

E1 describes the upstream: v0.4.0, plain JavaScript, `src/app.js` 2,310 lines
in one IIFE, `omml2latex.js` (435 lines, UMD), `wps-equations.js` (282),
`docx-floats.js` (90), `i18n.js` (573), 5 test files, CI on 3 OS × Node
18/20/22 plus an XeLaTeX job, copyright "Li Zhou".

**Search performed (2026-12-19, GitHub REST v3, authenticated):**

| Query | Result |
| --- | --- |
| `search/repositories?q=galleytex` | 0 hits |
| `search/repositories?q=galleytex+studio` | 0 hits |
| `search/repositories?q=word2latex+omml` / `docx+latex+omml2latex` | 0 relevant hits |
| `search/code?q=galleytex_studio` | 0 hits |
| `search/code?q=wps-equations.js` | 0 hits |
| `search/code?q=docx-floats.js` | 0 hits |
| candidate `LSZ-03/Word2LaTeX` inspected | Python project (`manuscript_compiler`), different codebase |

Conclusion: the upstream is private, renamed, or not publicly indexed, and
Part 1 of the brief (which presumably carried its URL) was not uploaded.
**Decision (ADR-0001): clean-room implementation.** No upstream code is
present in this repository; the upstream ideas (promoteBoldHeadings, WPS
equation handling, the test corpus approach) are re-derived from the brief's
description and credited in README.md.

## 3. Requirement-by-requirement status

### R8.1 Safe package reading — ✅ implemented

- `src/core/ooxml/package.ts`: magic-byte sniffing (R8.1.1), OLE → typed
  guidance error, part resolution through `[Content_Types].xml` + rels
  (R8.1.4), Strict OOXML namespace mapping with a diagnostic (R8.1.4),
  external relationships counted and never followed (R8.1.5), `vbaProject.bin`
  detected but never parsed (R8.1.5), lazy cached reads + diagnostics (R8.1.6).
- `src/core/ooxml/limits.ts`: whole-file 200 MiB, ≤5000 entries, per-part caps
  (64 MiB XML / 128 MiB media), 1 GiB total, 200:1 ratio (R8.1.2).
- `src/core/ooxml/zip.ts`: central-directory preflight (encrypted, methods,
  symlinks, traversal, drive letters, backslash, NUL, case-insensitive
  duplicates, declared-size and ratio bombs) + inflate through zlib
  `maxOutputLength` with a running total and CRC verification (R8.1.3).
- `src/core/ooxml/xml-parser.ts`: DOM-free namespace-aware parser (E14),
  DTD/`<!ENTITY` rejected, five predefined entities + numeric refs only,
  expansion budget, depth 256, nodes 5M (R8.1.7).

### R8.2 Pre-flight — ✅ implemented

`src/core/preflight/scanner.ts`: the brief's area table (citations, math,
headings, front matter, changes/notes, fields, figures, tables,
language/script, safety, compatibility) → findings with severity/count/≤60-char
examples and "what OmniTeX will do" / "what you can do in Word first" text
(R8.2.1); weighted forecast low/medium/high with monotonicity (R8.2.2/3,
property-tested) and top-3 drivers (R8.2.2); package-only scan runs before
conversion and the target-aware view embeds in the report (R8.2.5).

### R8.3 Structure — ✅ implemented (common cases)

Heading precedence (named styles incl. zh/ar, outline level, typed numbers,
ALL-CAPS, bold-only promotion with review rows) — `structure/headings.ts`;
front matter (title by style/largest-font, authors with particles, affiliation
parsing with en/zh/ar country table, author↔affiliation marks, abstract,
keywords, article type, running title, corresponding/equal-contribution) —
`structure/frontmatter.ts`; declarations in en/zh/ar — `classifyDeclarationHeading`;
typed-number stripping (R8.3.1); REF/PAGEREF → `\ref` with fallback text
(R8.3.7); lists grouped by `numId` (R8.3.9); tracked changes to final view
with counted deletions; comments dropped with ledger rows (R8.3.10).

### R8.4 Citations — ✅ implemented

Six families per the brief's table (`citations/extractors.ts`), shared field
state machine across paragraphs with depth ≤ 64 (`fields/field-parser.ts`),
guarded payload decoding (base64/url-safe, UTF-8/16, guarded JSON with
prototype-pollution key dropping, 1 MiB cap — `fields/payload.ts`), identity
precedence DOI→PMID→arXiv→ISBN→text with exact-only merging and near-duplicate
listing (`citations/identity.ts`), deterministic cite keys with ASCII fold
table and lock-file precedence (`citations/citekeys.ts`), refs.bib emission
with `von Last, Jr, First` names and `--` page ranges (`citations/bib.ts`),
edited-citation review rows (R8.4.3), mixed-plugin support (R8.4.4), uncited
items → `\nocite` (R8.4.10), typed-text fallback with reference-list parsing
(R8.4.11/12), and the R8.4.13 derivation property test.

### R8.5 Math — ✅ implemented

`math/omml2latex.ts` + `math/unicode-math.ts`: m:r (sty p/b/bi, `m:nor` →
`\text`), m:f (bar/lin/beV), m:sSup/sSub/sSubSup/sPre, m:rad (+degHide),
m:d (custom delimiters, `\middle`), m:nary (chr default ∫, sub/supHide),
m:limLow/limUpp, m:bar, m:acc (accent table), m:groupChr (underbrace/
overbrace), m:mat, m:eqArr, m:box/borderBox/phant, m:func (known functions),
math-alphanumeric blocks (bold/italic/script/fraktur/double-struck/sans/mono
+ Greek blocks with the [26][26][6] layout), invisible function-apply
stripping, math-mode escaping of raw specials. Unknown constructs →
`⟦FORMULA⟧` placeholder + diagnostic (R8.5.4, never invented math). OLE
objects → placeholder + original preview in `originals/` (E4 path); MTEF
decode deferred.

### R8.6 Images / R8.7 Tables — ✅ implemented

`images/images.ts`: format sniffing by magic, PNG chunk whitelist rebuild and
JPEG segment filter (metadata stripping, R8.6.3), BMP→PNG (zlib-wrapped
IDAT), dimension readers, extent → `\linewidth` fraction with 3 decimals
(R8.6.2), srcRect → trim validation, rotation. GIF/TIFF/EMF/WMF/SVG →
placeholders + originals. `tables/tables.ts`: booktabs, xltabular
(>20 rows or repeating header), multicolumn/multirow, `p{…}` fractions,
cell-level run rendering, nested-table flattening with ledger rows.

### R8.8 Targets + lint — ✅ implemented

Seven manifests (`targets/targets.ts` + emitted JSON): engines per publisher
(acmart → XeLaTeX, E2), front-matter macro styles (acmart/elsarticle/sn-jnl/
interact/lre/softwarex/generic), bibliography backends, TeX Live notes (sn-jnl 2018, E7),
interact **not bundled** (E6); lre reuses sn-jnl with the sn-apa reference style
(BYO, E7); softwarex is elsarticle (authoryear) with the bundled LPPL 1.3 class.
BYO targets also ship a standalone `preview-main.tex` render. Lint rules L001/L010/L011/L020/L022/L023/L040/
L050/L060/L070 implemented in `targets/lint.ts` (L021/L030 surface through
ledger rows).

### R8.9–R8.10 — partial (see ROADMAP)

Operator flows exist as CLI commands; the AI consent model is implemented as
an interface stub with **zero network**; the strace egress CI job and the §10
metrics [P10] are deferred.

### R8.11 Export — ✅ implemented

`export/pack.ts` + `ooxml/zip.ts` writer: sorted entries, 1980-01-01
timestamps, 0644, deflate level 6, UTF-8 name flag, canonical JSON (sorted
keys) — byte-identical exports proven by the determinism property test and a
dedicated CI job. Files: `main.tex`, `refs.bib`, `figures/`, `originals/`,
`omnitex.lock.json`, `conversion-report.json`/`.html` (counts, placeholders
What/Why/Where/To fix, ledger with ≤60-char nearest headings, citations table,
lint), `README_FIRST.txt` (en/zh/ar), `latexmkrc`, `target-manifest.json`.
R8.11.3 "no new fields" and R8.11.4 "canonical order" hold by construction.

## 4. Verification performed

- Unit + property suites (see `npm test` for the live count), all green:
  parser caps, zip reader/writer, field parser, citation extractors, identity,
  cite keys, bib emission, math conversions, names/countries/headings,
  reference parsers, typed citations, images, tables, escaping, preflight
  monotonicity, bib-derivation, end-to-end pipeline, byte-identical exports.
- End-to-end CLI: `examples/hello-manuscript.docx` → generic-article →
  **tectonic compile SUCCESS (≈36 KB PDF)**; elsarticle export generated.
- Strict TypeScript (src + tests) and type-aware ESLint clean; core banned
  from DOM globals and nondeterministic APIs by lint rule.

## 5. Known gaps (honest list)

1. Tauri desktop shell not built (no Rust toolchain in the build environment;
   the core is DOM-free to make the shell a thin wrapper — ROADMAP v0.3).
2. MTEF/OLE equation decoding is a placeholder path, not a decoder.
3. Real-corpus tuning has not happened (no corpus was available; none is
   committed).
4. `acmart.cls` / `elsarticle.cls` are NOT committed as binary blobs in this
   repo — manifests record the upstream URLs/licences, and the compile check
   for those targets runs where a TeX distribution provides them. (Class files
   should be vendored in a follow-up commit with their licence headers
   verbatim; see THIRD_PARTY_NOTICES.md.)
5. Mendeley Cite payload format stays **V1-open** exactly as the brief states;
   the sdt/base64 path is implemented against the documented shape.
6. §10–§15 items tracked in ROADMAP with [P10].

## 6. Secret hygiene

The repository was created with the operator's GitHub token used only for
repo creation/push; the token appears in the operator's own message and was
not committed to any file (grep-verified before push). A secret-scanning CI
step (gitleaks) is recommended as a fast follow [P10].
