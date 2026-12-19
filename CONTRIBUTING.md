# CONTRIBUTING

Thanks for looking at OmniTeX! The project has a small set of hard
guarantees — read `AGENTS.md` first; every PR is checked against them.

## Setup

```bash
npm install
npm run build && npm test
```

## Before you open a PR

1. `npx tsc -p tsconfig.json --noEmit && npx tsc -p tsconfig.test.json --noEmit`
2. `npx eslint src tests`
3. `npx vitest run`
4. If you touched export/render code: re-export the example twice and compare
   SHA-256 (the CI determinism job does this).
5. If you touched conversion behaviour: regenerate the example
   (`npx vitest run tests/unit/pipeline.test.ts`) and include the diff of
   `main.tex` in the PR description.

## What we especially welcome

- Real-corpus bug reports: a `.docx` that converts wrongly (share privately
  via security advisory if it's sensitive; otherwise attach a redacted copy)
  with the expected LaTeX.
- Mendeley Cite payload samples (the sdt/base64 shape stays V1-open in the
  brief until real files confirm it).
- Reference-list parser patterns for citation styles we don't cover yet.
- Documentation, especially non-English front-matter conventions (the
  country and declaration tables are en/zh/ar and easily extended).

## Code style

- Brief IDs in comments (`R8.4.6`, `E6`, `P4`) tie code to the spec.
- Ledger reason codes are `SCREAMING-KEBAB` and documented where declared.
- No new runtime dependencies in `src/` without an ADR.
