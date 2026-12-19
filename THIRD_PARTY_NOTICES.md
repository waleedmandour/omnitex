# THIRD_PARTY_NOTICES

OmniTeX v0.1.0 has **zero runtime dependencies** — everything in `src/` is
original code under the MIT licence (see LICENSE). Build/test tooling only:

| Component | Licence | Used for |
| --- | --- | --- |
| TypeScript | Apache-2.0 | build |
| Vitest | MIT | tests |
| ESLint + typescript-eslint | MIT | lint |
| Node.js | MIT-style | runtime |

## LaTeX class files

| Class | Source | Licence | Status |
| --- | --- | --- | --- |
| `acmart` | CTAN (https://ctan.org/pkg/acmart) | LPPL 1.3c | manifest references upstream; vendoring with original headers is a follow-up commit |
| `elsarticle` | CTAN (https://ctan.org/pkg/elsarticle) | LPPL 1.3 | manifest references upstream; same follow-up |
| `sn-jnl` | Springer Nature author pack | LPPL 1.3c (per hosted copy; confirm in the official zip — brief E7) | **bring-your-own**, never bundled |
| `interact` | Taylor & Francis author pack | no licence statement found (brief E6) | **bring-your-own only**; permission request tracked |

## Standards and data

- OOXML/OMML field behaviour follows ECMA-376 / MS-OI29500 as implemented by
  Word; citation payload shapes follow the CSL JSON schema as embedded by
  Zotero/Mendeley.
- The country table (`src/core/structure/countries.ts`) is original data
  derived from ISO 3166-1 alpha-2/alpha-3 codes.

## Brief attribution

The functional specification (R8.1–R8.11, phases, errata) comes from the
*GalleyTeX Desktop build brief* by Waleed Abumandour (2026-12-19). The brief
describes an upstream project (© Li Zhou) whose code is **not** included
here; see docs/ADR/0001.

## Tectonic (bundled PDF engine, desktop app only)

The Windows/macOS/Linux installers bundle the `tectonic` 0.15.0 engine
binary, © 2015–2026 the Tectonic Project (MIT licence,
https://tectonic-typesetting.github.io). It is invoked with a local bundle
file; OmniTeX's core contains no HTTP client and tectonic is never pointed
at a network bundle.

## Curated TeX bundle (bundled resource, desktop app only)

`bundle.tar` (shipped inside the installers) is a curated subset of the
tectonic default bundle (tlextras-2022.0r0, TeX Live 2022 derived), built by
harvesting exactly the files the engine fetches while compile-validating all
seven journal targets, plus same-family closure. TeX Live and its packages
are distributed under LPPL and other free licences (see
https://tug.org/texlive/license.html); no OmniTeX-specific modifications are
made to package contents. The subset and its provenance are pinned in
`src/pdf-engine/bundle.sha256`.
