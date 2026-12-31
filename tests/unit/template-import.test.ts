/**
 * Phase 4: user-uploaded template import (items 21-23, 25, 27, 28).
 *   - safety: path traversal, latexmkrc and executables are rejected;
 *   - detection: class, options, engine, bibliography, macro family;
 *   - unknown classes keep the sample preamble and fill mapped slots;
 *   - the export carries the template files and their hashes in the lock;
 *   - export stays byte-deterministic.
 */

import { describe, it, expect } from "vitest";
import { importTemplateZip, TemplateImportError } from "../../src/core/templates/importer.js";
import { buildZip, crc32 } from "../../src/core/ooxml/zip.js";
import { sha256HexSync } from "../../src/core/util/misc.js";
import { OoxmlPackage } from "../../src/core/ooxml/package.js";
import { Ledger } from "../../src/core/model/ir.js";
import { parseDocument } from "../../src/core/parser.js";
import { assembleManuscript } from "../../src/core/pipeline.js";
import { renderManuscript } from "../../src/core/render/renderer.js";
import { exportZip } from "../../src/export/pack.js";
import { getTarget } from "../../src/core/targets/targets.js";
import { buildDocx, tinyPng } from "../helpers/docx-builder.js";
import type { TargetManifest } from "../../src/core/targets/targets.js";

const SAMPLE_TEX = `\\documentclass[journal]{myjournal}
\\usepackage{graphicx}
\\usepackage{amsmath}
\\begin{document}
\\title{A test template}
\\maketitle
\\section{Intro}
Body text.
\\bibliographystyle{myjournal-ay}
\\bibliography{refs}
\\end{document}
`;

function zip(entries: Array<{ name: string; text: string }>): Uint8Array {
  return buildZip(entries.map((e) => ({ name: e.name, data: new TextEncoder().encode(e.text) })));
}

/** Raw stored-entry zip that bypasses buildZip's name validation — simulates
 *  a malicious publisher archive (the importer must guard its own side). */
function rawZip(entries: Array<{ name: string; text: string }>): Uint8Array {
  const chunks: Uint8Array[] = [];
  const enc = new TextEncoder();
  const central: Array<{ name: string; off: number; size: number; crc: number }> = [];
  let offset = 0;
  const u16 = (v: number): Uint8Array => new Uint8Array([v & 0xff, (v >> 8) & 0xff]);
  const u32 = (v: number): Uint8Array =>
    new Uint8Array([v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff]);
  for (const e of entries) {
    const data = enc.encode(e.text);
    const nameBytes = enc.encode(e.name);
    const crc = crc32(data);
    const local = [
      u32(0x04034b50), u16(20), u16(0), u16(0), u16(0), u16(0),
      u32(crc), u32(data.length), u32(data.length),
      u16(nameBytes.length), u16(0),
      nameBytes, data,
    ];
    const size = data.length + nameBytes.length + 30;
    central.push({ name: e.name, off: offset, size, crc });
    chunks.push(...local);
    offset += size;
  }
  const centralStart = offset;
  for (const c of central) {
    const nameBytes = enc.encode(c.name);
    chunks.push(
      u32(0x02014b50), u16(20), u16(20), u16(0), u16(0), u16(0), u16(0),
      u32(c.crc), u32(c.size), u32(c.size),
      u16(nameBytes.length), u16(0), u16(0), u16(0), u16(0), u32(0),
      u32(c.off), nameBytes,
    );
    offset += 46 + nameBytes.length;
  }
  const eocd = [
    u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length),
    u32(offset - centralStart), u32(centralStart), u16(0),
  ];
  chunks.push(...eocd);
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(total);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return out;
}

function bytesOf(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe("template import safety (Phase 4 item 22)", () => {
  it("rejects an archive whose entry escapes the root (traversal)", () => {
    const z = rawZip([
      { name: "myjournal.cls", text: "\\LoadClass{article}\n" },
      { name: "../evil.cls", text: "nope" },
    ]);
    expect(() => importTemplateZip(z)).toThrow(/path traversal/);
  });

  it("rejects latexmkrc and executables with plain reasons", () => {
    const z = zip([
      { name: "myjournal.cls", text: "\\ProvidesClass{myjournal}[2020/01/01 v1.0]\n\\LoadClass{article}\n" },
      { name: "latexmkrc", text: "$pdflatex = 'x';\n1;\n" },
      { name: "helper.pl", text: "print 1;\n" },
    ]);
    const { profile } = importTemplateZip(z);
    expect(profile.rejected.map((r) => r.name)).toEqual(expect.arrayContaining(["latexmkrc", "helper.pl"]));
    const latexmkrcReason = profile.rejected.find((r) => r.name === "latexmkrc")!.reason;
    expect(latexmkrcReason).toMatch(/Perl/);
  });

  it("refuses archives without a .cls", () => {
    const z = zip([{ name: "readme.txt", text: "no class here" }]);
    expect(() => importTemplateZip(z)).toThrow(TemplateImportError);
  });
});

describe("template detection (Phase 4 item 23)", () => {
  it("detects class, options, packages, engine and bibliography from the sample", () => {
    const z = zip([
      { name: "myjournal.cls", text: "\\ProvidesClass{myjournal}[2020/01/01 v1.0]\n\\LoadClass{article}\n" },
      { name: "myjournal-ay.bst", text: "% bst placeholder" },
      { name: "sample.tex", text: SAMPLE_TEX },
    ]);
    const { profile, files } = importTemplateZip(z, "My Journal");
    expect(profile.id).toBe("my-journal");
    expect(profile.documentclass).toBe("\\documentclass[journal]{myjournal}");
    expect(profile.packages).toEqual(expect.arrayContaining(["graphicx", "amsmath"]));
    expect(profile.engine).toBe("pdflatex");
    expect(profile.bstFile).toBe("myjournal-ay");
    expect(profile.bibliography).toBe("natbib-numeric");
    expect(profile.family).toBe("generic");
    // every file carries a sha256 (item 23)
    for (const f of files) expect(f.sha256).toHaveLength(64);
    expect(profile.files.length).toBe(3);
  });

  it("detects XeLaTeX from fontspec and the sn-jnl family from the class name", () => {
    const z = zip([
      { name: "sn-jnl.cls", text: "\\ProvidesClass{sn-jnl}\n" },
      { name: "sample.tex", text: "\\documentclass[sn-apa,pdflatex]{sn-jnl}\n\\usepackage{fontspec}\n\\begin{document}\\end{document}\n" },
    ]);
    const { profile } = importTemplateZip(z);
    expect(profile.family).toBe("sn-jnl");
    expect(profile.engine).toBe("xelatex");
    expect(profile.classSetsBibliographystyle).toBe(true);
    expect(profile.frontMatterMacros).toBe("sn-jnl");
  });
});

describe("unknown-class fallback keeps the sample preamble (Phase 4 item 25)", () => {
  it("renders with the sample preamble verbatim and flags unmapped slots", () => {
    const z = zip([
      { name: "myjournal.cls", text: "\\LoadClass{article}\n" },
      { name: "sample.tex", text: SAMPLE_TEX },
    ]);
    const { profile } = importTemplateZip(z);
    const flagged = profile.mappings.filter((m) => m.status === "flagged").map((m) => m.slot);
    // the sample has no author/affiliation/abstract/keywords macros — flagged
    expect(flagged).toEqual(expect.arrayContaining(["authors", "abstract", "keywords"]));
    expect(profile.preambleLines.some((l) => l.includes("graphicx"))).toBe(true);
  });
});

describe("template export (Phase 4 item 27)", () => {
  function msBytes(): Uint8Array {
    return buildDocx({
      paras: [
        { text: "Study", style: "Title" },
        { text: "Section", style: "Heading1" },
        { drawing: { relId: "rIdImg1", cx: 4572000, cy: 3048000 } },
      ],
      images: [{ relId: "rIdImg1", bytes: tinyPng(), name: "image1.png" }],
    });
  }

  it("copies the template files into template/ and records hashes in the lock", () => {
    const clsBytes = bytesOf("\\LoadClass{article}\n");
    const z = zip([
      { name: "myjournal.cls", text: "\\LoadClass{article}\n" },
      { name: "sample.tex", text: SAMPLE_TEX },
    ]);
    const { profile, files } = importTemplateZip(z);
    const pkg = OoxmlPackage.open(msBytes());
    const ledger = new Ledger();
    const parsed = parseDocument(pkg, ledger);
    const { manuscript } = assembleManuscript(pkg, ledger, parsed);
    const manifest: TargetManifest = {
      ...getTarget("generic-article")!,
      id: `template-${profile.id}`,
      documentclass: profile.documentclass,
      customPreamble: profile.preambleLines,
      templateId: profile.id,
    };
    const render = renderManuscript(manuscript, manifest, {
      ledger,
      bookmarks: parsed.bookmarks,
      figureExt: () => "png",
      refLabel: () => null,
    });
    const { files: projectFiles } = exportZip({
      manuscript,
      target: manifest,
      render,
      lint: [],
      ledger,
      preflight: { findings: [], forecast: "low", drivers: [], target: manifest.id },
      nearDuplicates: [],
      source: { name: "t.docx", sha256: sha256HexSync(msBytes()), sizeBytes: msBytes().length },
      sourceBaseName: "t",
      templateFiles: files.map((f) => ({ name: f.name, sha256: f.sha256, bytes: f.bytes })),
    });
    const names = projectFiles.map((f) => f.name);
    // .cls lands at the project ROOT (LaTeX does not search project subdirs —
    // the export must compile with the imported class present); support files
    // go under template/
    expect(names).toContain("myjournal.cls");
    expect(names).toContain("template/sample.tex");
    const lock = projectFiles.find((f) => f.name === "omnitex.lock.json")!;
    const lockJson = JSON.parse(new TextDecoder().decode(lock.data)) as { template?: { files?: Array<{ name: string; sha256: string }> } };
    expect(lockJson.template?.files?.some((f) => f.name === "myjournal.cls" && f.sha256 === sha256HexSync(clsBytes))).toBe(true);
  });

  it("two exports of the same input stay byte-identical (P6)", () => {
    const z = zip([
      { name: "myjournal.cls", text: "\\LoadClass{article}\n" },
      { name: "sample.tex", text: SAMPLE_TEX },
    ]);
    const { profile, files } = importTemplateZip(z);
    const docx = msBytes();
    const buildOnce = (): Uint8Array => {
      const pkg = OoxmlPackage.open(docx);
      const ledger = new Ledger();
      const parsed = parseDocument(pkg, ledger);
      const { manuscript } = assembleManuscript(pkg, ledger, parsed);
      const manifest: TargetManifest = {
        ...getTarget("generic-article")!,
        id: `template-${profile.id}`,
        documentclass: profile.documentclass,
        customPreamble: profile.preambleLines,
        templateId: profile.id,
      };
      const render = renderManuscript(manuscript, manifest, {
        ledger, bookmarks: parsed.bookmarks, figureExt: () => "png", refLabel: () => null,
      });
      return exportZip({
        manuscript, target: manifest, render, lint: [], ledger,
        preflight: { findings: [], forecast: "low", drivers: [], target: manifest.id },
        nearDuplicates: [],
        source: { name: "t.docx", sha256: sha256HexSync(docx), sizeBytes: docx.length },
        sourceBaseName: "t",
        templateFiles: files.map((f) => ({ name: f.name, sha256: f.sha256, bytes: f.bytes })),
      }).zip;
    };
    expect(Buffer.from(buildOnce()).equals(Buffer.from(buildOnce()))).toBe(true);
  });
});
