# ADR-0006 — Determinism contract and the lock file

- Status: accepted

## Context

R8.11.2 requires byte-identical exports for the same source + settings.
Anything derived from wall-clock time, locale APIs, or randomness breaks it.

## Decision

- Render and export code may not use `Date.now`, `Math.random`, or
  `performance.now` (enforced by ESLint in `src/core/render/**` and
  `src/export/**`; core-wide too).
- Cite keys are derived in identity-hash order with a fixed ASCII fold table;
  once assigned they live in `omnitex.lock.json` and win verbatim on every
  re-export (P6). The lock file contains no timestamps — its identity is the
  source file's SHA-256.
- The ZIP writer pins timestamps (1980-01-01), permissions (0644), entry
  order (UTF-8 byte sort), and compressor settings (deflate level 6); JSON
  payloads are emitted with sorted keys.

## Consequences

- CI re-exports the example twice and compares SHA-256 on every push.
- Deterministic exports make diff-based review of conversion changes possible.
