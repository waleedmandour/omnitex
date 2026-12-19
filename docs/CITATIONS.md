# Citations in OmniTeX (R8.4)

How OmniTeX reads citations from a Word manuscript and rebuilds them as
`\cite` + `refs.bib`.

## The six families

| Family | Where it lives in the .docx | Fidelity |
| --- | --- | --- |
| Mendeley Cite | `w:sdt` tagged `MENDELEY_CITATION_v3_<base64 JSON>` | high when the payload carries itemData; the payload format itself stays **V1-open** until real files confirm it |
| Mendeley legacy | field `ADDIN CSL_CITATION {json}` / `ADDIN Mendeley Citation` | high |
| Zotero | field `ADDIN ZOTERO_ITEM CSL_CITATION {json}` | high |
| EndNote | field `ADDIN EN.CITE` (+ `EN.CITE.DATA` or `w:fldData`) | best effort (brief) — confidence 0.55 |
| Word sources | field `CITATION Tag \l 1033` + `customXml/item*.xml` | high |
| Typed text | `[1]`, `[1-3]`, `(Smith, 2020)` in plain runs | linked to the parsed reference list; unlinked stays literal |

Mixed families are allowed; every occurrence keeps its family and its rendered
text as evidence.

## Edited citations (R8.4.3)

Legacy plugins store `previouslyFormattedCitation`. When the rendered text
diverges from it, the occurrence gets a review row. Mendeley Cite exposes
`isEdited` / `manualOverride.isManuallyOverridden` directly.

## Identity (R8.4.5)

Precedence: DOI (lower-cased, `https://doi.org/` stripped) → PMID → arXiv →
ISBN → normalised first-author family + year + first 40 title characters.
Only **exact** identities merge; near-duplicates (same family+year,
overlapping titles) are listed for review, never merged silently. On conflict
the record with more fields wins and the alternative is preserved in the
report.

## Cite keys (R8.4.6, P6)

`<ascii-family><year><first-title-word>`, ASCII-folded by a fixed table
(never a locale API). Non-Latin family → `ref` + 8 hex digits of
SHA-256(identity). Collisions get `a`, `b`, … in identity-hash order, so keys
are stable regardless of document order. Once assigned, keys live in
`omnitex.lock.json` and win verbatim on re-export.

## refs.bib (R8.4.7)

- Names as `von Last, Jr, First`; organisations braced.
- Page ranges use `--` (idempotent normalisation for en-dashes).
- Titles double-braced by default (case preserved).
- No `abstract`/`file` fields ever exported.
- Entry types per the CSL mapping in `src/core/citations/csl.ts` (Appendix B
  substitute), pinned by tests.
- Property test R8.4.13: every emitted value derives from source data — the
  emitter cannot invent fields.

## The uncited and the unresolved

- Items present in the source bibliography but never cited → `\nocite` (after
  the brief's confirmation requirement) with a ledger row.
- Occurrences that cannot be resolved to a record keep their rendered text
  (e.g. `[3]`), which stays correct against the kept reference list.
