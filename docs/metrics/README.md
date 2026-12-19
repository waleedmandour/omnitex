# Metrics (R8.10) — status

The brief's §10 (metrics definitions and the egress test) was not part of the
uploaded plan; this file records what v0.1 measures and what is deferred.

## Measured today

- **Conversion correctness:** 104 tests incl. property tests for export
  determinism, preflight monotonicity, and bib-field derivation.
- **Compile success:** the compile-check job converts the example and builds a
  PDF with tectonic on every push.
- **Reproducibility:** CI re-exports the example twice and compares SHA-256.
- **Report contents:** placeholders (What/Why/Where/To fix), lint findings,
  citation confidence per item, ledger rows per conversion.

## Deferred [P10]

- Corpus-level precision/recall targets for citations/structure (needs the
  operator's real corpus + §10 definitions).
- Performance budget (p95 conversion time per MB) — measure once real
  manuscripts land.
- Egress test: run the CLI under `strace -f -e trace=network` in CI and fail
  on any socket open (the core contains no HTTP client today, so this is a
  belt-and-suspenders job).
