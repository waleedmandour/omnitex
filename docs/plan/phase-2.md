# docs/plan/phase-2.md — Targets & citations (mostly DONE in v0.1)

Brief §9 Phase 2 mapped to what exists.

| Brief task | Status | Where |
| --- | --- | --- |
| Target adapters: generic-article, acmart, elsarticle, sn-jnl, interact | ✅ | src/core/targets/targets.ts (+ manifests in targets/*.manifest.json) |
| Front-matter macros per publisher (E8/E9/E7) | ✅ | src/core/render/renderer.ts (emitFrontMatter) |
| Lint rules L001–L070 | ✅ core set (L001, L010, L011, L020, L022, L023, L040, L050, L060, L070) | src/core/targets/lint.ts |
| Citation review flow | ✅ report tables + lock-file overrides; UI deferred to v0.3 | src/export/pack.ts report |
| Crossref lookup (opt-in, E3 consent) | ❌ v0.2 — interface stub only, zero network | — |
| Bring-your-own template importer with hash check | ✅ shipped (CLI `template add` + desktop card; SHA-256 per file in the profile and in omnitex.lock.json) | — |

## Operator actions tracked by the brief

- **Permission request to Taylor & Francis** for redistributing `interact.cls`
  (E6). Template text (to send from the author's account, since the request
  must come from a human):

  > Subject: Permission to redistribute interact.cls in an open-source
  > conversion tool
  >
  > Dear Taylor & Francis author support,
  > I maintain OmniTeX, an MIT-licensed open-source tool that converts Word
  > manuscripts into LaTeX for journal templates. To support T&F journals I
  > would like to bundle `interact.cls` (v1.05) with the tool, with full
  > attribution and the original header intact. The class header carries no
  > licence statement, so I am asking directly: may we redistribute the class
  > file (unmodified) with attribution in https://github.com/waleedmandour/omnitex ?
  > Until a decision, the tool ships a bring-your-own workflow and does not
  > bundle the file.

- **V1 open item:** confirm the Mendeley Cite payload format against real
  documents (the sdt + base64 path is implemented; sample files welcome as
  issues).
