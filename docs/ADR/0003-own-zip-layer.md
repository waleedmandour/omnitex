# ADR-0003 — Own ZIP reader/writer, no third-party archive dependency

- Status: accepted

## Context

R8.1 demands a bounded reader that enforces limits on ACTUAL bytes (declared
sizes lie), and R8.11.3 demands a reproducible writer (sorted entries, fixed
timestamps, fixed permissions, one pinned compressor). JSZip's dual MIT/GPLv3
licence is workable but heavy, and its writer is not byte-deterministic by
default.

## Decision

- Reader: parse the central directory without inflating (declared-size,
  ratio, flags, symlink, name checks), then inflate per entry through Node's
  `zlib.inflateRawSync` with `maxOutputLength` plus a running total counter
  and CRC verification.
- Writer: ~120 lines — sorted-by-UTF-8 entries, DOS timestamp 1980-01-01
  00:00:00, external attrs 0o100644, deflate level 6, UTF-8 name flag, no
  extra fields.

## Consequences

- Zero runtime dependencies for the whole core (`package.json` has none).
- ZIP64 reading is supported via the 64-bit EOCD; the writer avoids ZIP64 by
  design (export projects are small).
- Determinism is a property-tested and CI-enforced contract.
