# ADR-0004 — Headless core, CLI first, desktop shell later

- Status: accepted

## Context

The brief's Phase 1 targets a Tauri desktop app, but the build environment
has no Rust toolchain, and committing unverifiable Rust would violate the
verification policy. The brief's own architecture note (E14, R8.3.11) demands
a DOM-free, worker-capable core.

## Decision

v0.1 ships the headless core + CLI only. All conversion logic lives under
`src/core` and is banned from DOM globals and nondeterministic APIs by ESLint.
The Tauri shell (v0.3) becomes a thin wrapper: one `convert` call, one
`preflight` call, plus UI state.

## Consequences

- Everything in v0.1 is verifiable end-to-end today (tests + tectonic).
- The desktop shell has no core changes to make — it is UI-only work.
- Rust/Tauri scaffolding will be added only when it can be compiled and
  checked in CI.
