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
