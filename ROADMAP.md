# ROADMAP — OmniTeX

Status against the GalleyTeX Desktop build brief (Part 2, §8–§9). Sections
§10–§15 and Appendices A–D of the brief were **not part of the uploaded plan**;
every dependency on them is marked [P10] and implemented from the inline
requirements where possible.

## v0.1 (this release)

| Brief item | Status |
| --- | --- |
| R8.1 Safe package reading (magic bytes, ZIP preflight, bounded inflate, rels, Strict OOXML, diagnostics) | ✅ done, tested |
| R8.2 Pre-flight scanner (areas, weights, monotonic forecast, drivers, en-language findings) | ✅ done, tested |
| R8.3 Structure recovery (headings, front matter, declarations, numbering, lists, tracked changes) | ✅ done for the common cases |
| R8.4 Citations (all six families, identity, cite keys, refs.bib, lock, edited-citation rows) | ✅ done; EndNote best-effort by brief |
| R8.5 Math (OMML → LaTeX; OLE placeholder path) | ✅ done; MTEF decode deferred |
| R8.6 Images (strip/convert/geometry; EMF/WMF/SVG placeholders) | ✅ done; TIFF stays [VERIFY] per brief |
| R8.7 Tables (booktabs, xltabular, merges, nested flatten) | ✅ done |
| R8.8 Targets (generic-article, acmart, elsarticle, sn-jnl, interact, lre, softwarex + lint) | ✅ done; class bundling for acmart/elsarticle/softwarex (elsarticle-based) only |
| R8.9 (operator flows, AI consent UI) | partial — CLI flows done; AI providers are interface stubs only, zero network |
| R8.10 (metrics, egress test) | partial — determinism property-tested; strace egress job deferred [P10] |
| R8.11 Export (reproducible ZIP, reports, lock, README_FIRST) | ✅ done, byte-identical in CI |
| Phases 0–2 (§9): foundation, core engine, targets | ✅ this release |
| Phases 3–6 (§9): citations hardening, AI + registry (opt-in), signing/updates, hardening | next |

## v0.2 — citations & structure hardening

- Real-corpus validation: run against a corpus of real Word manuscripts
  (operator-supplied; none are committed) and tune the reference parsers and
  heading precedence on the results.
- Mendeley Cite format confirmation (V1 open item in the brief): decode real
  `MENDELEY_CITATION_v3_` payloads contributed by users.
- Crossref lookup as an **opt-in** provider with the consent model from the
  brief (E3): explicit per-session consent, zero calls without it.
- Numbering.xml-based list formatting (decimal/roman/letter), REF→`\ref`
  confidence scoring improvements.
- Footnote placement polish (table footnotes via `threeparttable`).

## Shipped in v0.1 — desktop shell (was planned as v0.3)

- **Shipped in v0.1.0**: the Tauri v2 shell (Open → Review → Export),
  the built-in offline PDF preview (bundled tectonic + curated TeX
  bundle, R8.12), and the author-designed app icon with an About/citation
  dialog (Zenodo DOI 10.5281/zenodo.25427037)
  around the headless core with the `omnitex-cli` sidecar — see
  docs/UI_PLAN.md and .github/workflows/release.yml (Windows .exe/.msi,
  macOS arm64 + x86 .dmg, Linux .deb/.AppImage).
- Still planned: per-family citation review table, per-occurrence overrides,
  placeholder cards, verify screen side-by-side PDF vs Word.
- Signing + update pipeline [P10 — §12 was not in the uploaded plan]: minisign
  or platform stores per the brief's requirement to pin one release channel.
- Zero-egress CI job (strace netopen test) [P10].

## v0.4 — equations & figures

- MTEF v3 / Equation.KSEE3 decoding (the brief's E4 describes the upstream's
  existing decoder; a clean-room decoder is tracked here).
- SVG embedding (svgo + Inkscape-free path) and EMF → PDF via libemf.
- TIFF decode decision once the brief's [VERIFY] upstream note is resolved.

## v1.0 — release gate

- All lint rules L001–L070 implemented and documented.
- Operator inputs from the brief (§15) satisfied.
- 3-OS × Node matrix green, determinism + compile jobs green.
- Public v1.0.0 with signed artifacts.

## Non-goals (v1)

- Word → LaTeX with full fidelity of Word's layout layer (frames, text boxes,
  WordArt). OmniTeX converts manuscript *content*, not layout art.
- Cloud/online conversion. The zero-network stance is a product principle
  (P0/P1), not a limitation.
