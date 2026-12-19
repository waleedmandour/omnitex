# ADR-0002 — DOM-free XML parser with hard caps

- Status: accepted

## Context

R8.1.7 and E14 require a pure-JS, namespace-aware XML parser that works in
Node and Workers, with DTDs off, entity expansion capped, depth ≤ 256 and
≤ 5M nodes. Popular parsers either pull a DOM dependency, expand entities by
default, or are hard to cap from the outside.

## Decision

A ~450-line hand-rolled parser (`src/core/ooxml/xml-parser.ts`):

- Namespace resolution per element from `xmlns`/`xmlns:p` scopes; qname +
  local + resolved-URI accessors (Word OOXML mixes prefixes; lookups by local
  name are provided because real documents vary).
- DOCTYPE and `<!ENTITY` are hard errors; only the five predefined entities
  plus numeric character references, with a total expansion budget.
- Depth cap (256) and total node cap (5M) enforced while building; iterative
  descendant traversal (no recursion for walks).
- Lightweight element tree, no external dependency.

## Consequences

- Every structural lookup in the codebase uses qualified or local-name
  matching deliberately: qualified (`w:t`, `m:oMath`) where the document's
  own prefix is stable, local-name helpers where producers vary prefixes.
- Parser behaviour is pinned by unit tests including bomb cases; the
  differential test against a browser DOMParser is planned as the corpus
  lands.
