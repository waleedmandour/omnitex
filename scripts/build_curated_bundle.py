#!/usr/bin/env python3
"""
Rebuild the curated offline TeX bundle (Phase 5 item 30).

The pinned bundle (src/pdf-engine/bundle.sha256) was curated from
tlextras-2022.0r0 (default_bundle_v33). That generation ships classes that
have since moved (elsarticle 3.5, acmart 2.22, sn-jnl template v3) — before
releasing against a new class, REBUILD the bundle so the curated generation
matches the templates OmniTeX emits. The rebuild must include, at minimum:

  * cmr10 and the Computer Modern fonts (the placeholder figure document
    needs them; a missing cmr10 breaks the preview build outright);
  * Amiri (Amiri-Regular/Bold/Italic/BoldItalic.ttf) — Arabic text now
    switches projects to XeLaTeX, and a bundle without Amiri silently drops
    Arabic glyphs with only font warnings;
  * xelatex machinery: fontspec, bidi, xetex drivers;
  * the classes and reference styles OmniTeX emits (elsarticle, acmart,
    xltabular/ltablex/tabularx, booktabs, multirow, ulem, natbib, ...).

Usage:
    python3 scripts/build_curated_bundle.py --cache-dir <dir> --out omnitex-tectonic-bundle.tar

<dir> holds the files tectonic fetched during compile verification
(tectonic's cache, flattened to relative paths, e.g. texmf-dist/tex/...).
The script writes SHA256SUM first (deterministic order), verifies the
required inclusions above, then tars the directory. Pin the resulting zip's
SHA-256 in src/pdf-engine/bundle.sha256.
"""

import argparse
import hashlib
import os
import sys
import tarfile
from pathlib import Path

REQUIRED_SUBSTRINGS = [
    "texmf-dist/fonts/type1/public/amsfonts/cm/cmr10.pfb",
    "texmf-dist/fonts/opentype/public/amiri/Amiri-Regular.ttf",
    "texmf-dist/fonts/truetype/public/amiri/Amiri-Regular.ttf",
    "texmf-dist/tex/latex/fontspec/fontspec.sty",
    "texmf-dist/tex/xelatex/bidi/bidi.sty",
    "texmf-dist/tex/latex/elsarticle/elsarticle.cls",
    "texmf-dist/tex/latex/xltabular/xltabular.sty",
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    ap = argparse.ArgumentParser(description="Rebuild the curated TeX bundle.")
    ap.add_argument("--cache-dir", required=True, help="directory of fetched bundle files (texmf-dist/... layout)")
    ap.add_argument("--out", required=True, help="output .tar path")
    args = ap.parse_args()

    root = Path(args.cache_dir)
    if not root.is_dir():
        print(f"cache dir not found: {root}", file=sys.stderr)
        return 2

    files = sorted(p for p in root.rglob("*") if p.is_file())
    if not files:
        print("cache dir is empty", file=sys.stderr)
        return 2

    # required inclusions guard (cmr10, Amiri, fontspec/bidi, classes)
    rels = {p.relative_to(root).as_posix() for p in files}
    missing = [r for r in REQUIRED_SUBSTRINGS if r not in rels]
    if missing:
        print("bundle is missing required files — compile-verify a document that uses them first:", file=sys.stderr)
        for m in missing:
            print(f"  {m}", file=sys.stderr)
        return 1

    # deterministic SHA256SUM (sorted by path bytes, hex digest, two spaces)
    lines = []
    for p in files:
        rel = p.relative_to(root).as_posix()
        lines.append(f"{sha256_file(p)}  {rel}\n")
    (root / "SHA256SUM").write_text("".join(lines), encoding="utf-8")

    with tarfile.open(args.out, "w") as tar:
        for p in sorted(root.rglob("*")):
            tar.add(p, arcname=p.relative_to(root.parent).as_posix(), recursive=False)

    out_hash = sha256_file(Path(args.out))
    print(f"wrote {args.out} ({len(files) + 1} entries)")
    print(f"sha256: {out_hash}")
    print("pin this hash in src/pdf-engine/bundle.sha256 and attach the bundle to a GitHub release")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
