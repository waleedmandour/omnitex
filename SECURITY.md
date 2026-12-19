# SECURITY.md — OmniTeX security policy

## Supported version

Security fixes land on `main` and are released as patch versions from there.

## Reporting

Open a **private** GitHub security advisory (Security → Report a
vulnerability) rather than a public issue. Please include a minimal
`.docx` that triggers the problem when possible — it will not be shared.

## Threat model (what OmniTeX defends against)

OmniTeX parses untrusted `.docx` files fully offline. The parser never
executes content, never fetches anything, and caps every decode:

| Attack | Defence |
| --- | --- |
| ZIP bombs (declared-size lies, ratio bombs) | central-directory preflight (R8.1.2): per-entry caps (64 MiB XML / 128 MiB media), 1 GiB total, 200:1 ratio for entries > 1 MiB; then bounded inflate via `maxOutputLength` + running total + CRC check (R8.1.3) |
| XXE / billion laughs | no DTD processing at all; `<!DOCTYPE`/`<!ENTITY` are errors; only the five predefined entities + numeric refs; expansion budget; depth 256; nodes 5M |
| Path traversal on extraction | entry names rejected: `..`, `.`, absolute, drive letters, backslashes, NUL; no filesystem writes from package content |
| Symlink entries | Unix-mode symlink attributes rejected |
| Encrypted / macro packages | encrypted entries rejected; `vbaProject.bin` detected but never parsed or executed |
| Strict OOXML quirks | namespaces mapped to Transitional, with a diagnostic |
| Malicious hyperlinks | external relationships are counted and reported, never fetched |
| Plugin payloads (CSL JSON, base64, EN.CITE XML) | guarded JSON (prototype-pollution keys dropped, depth/size caps), payload size cap, XML parsed with the capped parser |
| Privacy (embedded metadata) | PNG/JPEG metadata stripped; originals preserved only inside the export bundle |

## Hard guarantees for v0.1

- **Zero network.** The core contains no HTTP client at all; there is no
  telemetry, no update check, no lookup service.
- **No code execution from documents.** Fields, macros, and objects are data.
- **Deterministic exports.** Same input → byte-identical ZIP (CI-enforced).

## Known limitations

- The bounded reader trusts the ZIP central directory structure to be
  well-formed enough to parse (garbage fails closed with `PackageError`).
- Bring-your-own class files (sn-jnl/interact) are compiled by the user's own
  LaTeX engine — OmniTeX does not sandbox the engine; use
  `-no-shell-escape` (the built-in compile check does).
