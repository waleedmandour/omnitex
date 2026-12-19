# ADR-0001 — Name, licence, and relationship to the upstream project

- Status: accepted (2026-12-19)
- Deciders: Waleed Abumandour

## Context

The GalleyTeX Desktop build brief (Part 2, E1) describes an upstream
JavaScript project (v0.4.0, © Li Zhou) whose Phase 0 assumed a fork. The
upstream could not be located publicly (GitHub repository and code search,
multiple queries; see `docs/AUDIT.md` §2), and Part 1 of the brief — which
would carry the URL — was not part of the uploaded plan.

## Decision

1. **Clean-room implementation.** This repository re-implements the brief's
   functional specification (§8) from scratch in strict TypeScript. No
   upstream code is vendored; upstream ideas described in the brief are
   credited in the README.
2. **Name.** The operator chose "TeXify" or "OmniTeX"; "TeXify" collides with
   well-known projects (VikParuchuri/texify 1.1k★ math-OCR, TeXiFy-IDEA 989★),
   while `omnitex` is free on npm with only zero-star collisions.
   **OmniTeX** it is; the GitHub repository is `waleedmandour/omnitex`.
3. **Licence.** MIT for this codebase (operator's repository, permissive
   ecosystem). Bundled third-party class files carry their own LPPL headers
   and are documented in THIRD_PARTY_NOTICES.md. The MIT choice is recorded
   as an operator decision in the brief's ADR-0001 slot.

## Consequences

- No Phase-0 fork-audit of upstream code was possible; the audit effort went
  into auditing the brief itself (`docs/AUDIT.md`).
- Attribution duties: credit the brief author and the described upstream
  without implying code lineage.
