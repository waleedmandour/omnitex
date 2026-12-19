# ADR-0005 — Class bundling policy (E6/E7)

- Status: accepted

## Context

E6: `interact.cls` v1.05 carries no licence statement in its header — bundling
it would redistribute a file of unclear licence. E7: `sn-jnl.cls` declares
LPPL 1.3c in a hosted copy, but the authoritative class ships inside the
journal's template zip.

## Decision

- **Bundled:** `acmart` (LPPL 1.3c) and `elsarticle` (LPPL 1.3) may be
  vendored with their original headers; THIRD_PARTY_NOTICES.md records the
  source and version. (v0.1 records the upstream URLs; vendoring the class
  files verbatim is a follow-up commit so licence headers are preserved
  byte-for-byte from CTAN.)
- **Bring-your-own:** `sn-jnl` and `interact` are never bundled. Their
  adapters render a compilable generic-article preview and emit lint `L040`
  until the class is supplied. The importer (v0.3) hash-checks supplied files
  and stores the hash in the lock file.
- A permission request to Taylor & Francis for `interact.cls` is tracked in
  `docs/plan/phase-2.md`.

## Consequences

- No licence risk from unlicenced redistribution.
- sn-jnl/interact users always get a working preview plus exact front-matter
  macros for when the class is present.
