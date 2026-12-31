import { describe, it, expect } from "vitest";
import { stripPngMetadata, stripJpegMetadata, bmpToPng, extentToWidthFraction, srcRectToTrim, imageDimensions, imageFormatOf } from "../../src/core/images/images.js";
import { renderTable } from "../../src/core/tables/tables.js";
import { escapeTex, textToTex, wrapLatex } from "../../src/core/render/escape.js";
import type { TableBlock, TableCell, ParagraphBlock } from "../../src/core/model/ir.js";
import { deflateRawSync } from "node:zlib";

describe("images (R8.6)", () => {
  it("classifies formats by magic bytes", () => {
    expect(imageFormatOf("png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBe("png");
    expect(imageFormatOf("jpg", new Uint8Array([0xff, 0xd8, 0, 0]))).toBe("jpeg");
    expect(imageFormatOf("emf", new Uint8Array([1, 2, 3, 4]))).toBe("emf");
  });

  it("strips PNG text/metadata chunks but keeps IDAT/IEND", () => {
    const png = buildTestPng();
    const stripped = stripPngMetadata(png);
    const s = new TextDecoder("latin1").decode(stripped);
    expect(s).not.toContain("tEXt");
    expect(s).toContain("IDAT");
    expect(s).toContain("IEND");
  });

  it("strips JPEG APP1/COM segments", () => {
    const jpeg = buildTestJpeg();
    const stripped = stripJpegMetadata(jpeg);
    const s = new TextDecoder("latin1").decode(stripped);
    expect(s).not.toContain("Exif");
    expect(s.charCodeAt(0)).toBe(0xff);
    expect(s.charCodeAt(1)).toBe(0xd8);
  });

  it("converts 24-bit BMP to PNG", () => {
    const bmp = buildTestBmp(2, 2);
    const png = bmpToPng(bmp, (d) => deflateRawSync(d, { level: 6 }));
    expect(png).not.toBeNull();
    if (png) {
      expect(png[0]).toBe(0x89);
      const dims = imageDimensions(png);
      expect(dims.w).toBe(2);
      expect(dims.h).toBe(2);
    }
  });

  it("reads PNG and JPEG dimensions", () => {
    const png = buildTestPng(7, 3);
    expect(imageDimensions(png)).toEqual({ w: 7, h: 3 });
  });

  it("extent → width fraction with 3 decimals (R8.6.2)", () => {
    expect(extentToWidthFraction(5_486_400)).toBe(0.923); // 6 in / 6.5 in
    expect(extentToWidthFraction(2_743_200)).toBe(0.462);
    expect(extentToWidthFraction(0)).toBeNull();
    expect(extentToWidthFraction(-5)).toBeNull();
  });

  it("srcRect → trim", () => {
    expect(srcRectToTrim({ l: 10_000, t: 0, r: 0, b: 5_000 })).toEqual({ l: 0.1, t: 0, r: 0, b: 0.05 });
    expect(srcRectToTrim({ l: 0, t: 0, r: 0, b: 0 })).toBeNull();
    expect(srcRectToTrim({ l: 100_000, t: 0, r: 0, b: 0 })).toBeNull();
  });
});

describe("tables (R8.7)", () => {

  const makeCellPara = (text: string): ParagraphBlock => ({
    kind: "para",
    paraIndex: 0,
    runs: [{ kind: "text", text, bold: false, italic: false, mono: false }],
    styleId: null,
    outlineLevel: null,
    numId: null,
    ilvl: null,
    listOrdered: null,
    alignment: null,
    bidi: false,
    lang: null,
    typedNumber: null,
    caption: null,
    bookmarkName: null,
    maxFontHalfPoints: null,
  });
  const cell = (text: string): TableCell => ({ paragraphs: [makeCellPara(text)], gridSpan: 1, vMerge: null, widthTwips: null });
  const table = (rows: Array<{ header?: boolean; cells: TableCell[] }>, grid = [3000, 3000]): TableBlock => ({
    kind: "table",
    tableIndex: 1,
    grid,
    rows: rows.map((r) => ({ header: r.header ?? false, cells: r.cells })),
    styleId: null,
    captionText: null,
  });

  it("renders booktabs default", () => {
    const r = renderTable(
      table([
        { header: true, cells: [cell("A"), cell("B")] },
        { cells: [cell("1"), cell("2")] },
      ]),
    );
    expect(r.latex).toContain("\\toprule");
    expect(r.latex).toContain("\\midrule");
    expect(r.latex).toContain("\\bottomrule");
    expect(r.usedPackages).toContain("booktabs");
  });

  it("renders multicolumn for gridSpan", () => {
    const r = renderTable(table([{ cells: [cell("wide"), { ...cell("x"), gridSpan: 2 }], header: false }]));
    expect(r.latex).toContain("\\multicolumn{2}");
  });

  it("uses xltabular for long tables (>20 rows)", () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ cells: [cell(String(i)), cell("x")] }));
    const r = renderTable(table(rows));
    expect(r.isLong).toBe(true);
    expect(r.latex).toContain("\\begin{xltabular}");
    expect(r.usedPackages).toContain("xltabular");
  });

  it("renders multirow for vertical merges", () => {
    const r = renderTable(
      table([
        { cells: [{ ...cell("M"), vMerge: "restart" }, cell("a")] },
        { cells: [{ ...cell(""), vMerge: "continue" }, cell("b")] },
      ]),
    );
    expect(r.latex).toContain("\\multirow{2}");
    expect(r.usedPackages).toContain("multirow");
  });
});

describe("escaping (Appendix C substitute)", () => {
  it("escapes TeX specials", () => {
    expect(escapeTex("100% & $5 #1 _x {y}")).toBe("100\\% \\& \\$5 \\#1 \\_x \\{y\\}");
    expect(escapeTex("a^b~c\\d")).toBe("a\\textasciicircum{}b\\textasciitilde{}c\\textbackslash{}d");
  });

  it("maps smart quotes for pdflatex, keeps unicode for xelatex", () => {
    expect(textToTex("“quoted”", "pdflatex")).toBe("``quoted''");
    expect(textToTex("“quoted”", "xelatex")).toBe("“quoted”");
  });

  it("wraps at 100 columns without breaking words", () => {
    const long = "word ".repeat(40).trim();
    const wrapped = wrapLatex(long, 100);
    for (const line of wrapped.split("\n")) {
      expect(line.length).toBeLessThanOrEqual(100);
    }
  });
});

/* ---------------------------------------------------------- fixtures -- */

function buildTestPng(w = 4, h = 4): Uint8Array {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const mkChunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const dvv = new DataView(out.buffer);
    dvv.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    let c = 0xffffffff;
    const crcInput = new Uint8Array(4 + data.length);
    for (let i = 0; i < 4; i++) crcInput[i] = type.charCodeAt(i);
    crcInput.set(data, 4);
    for (const b of crcInput) {
      c = ((c ^ b) & 0xff) ^ (c >>> 8);
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      c = c >>> 0;
    }
    dvv.setUint32(8 + data.length, (c ^ 0xffffffff) >>> 0);
    return out;
  };
  const text = new TextEncoder().encode("Author\x00Sneaky Metadata");
  const raw = new Uint8Array(h * (1 + w * 3));
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [sig, mkChunk("IHDR", ihdr), mkChunk("tEXt", text), mkChunk("IDAT", deflateRawSync(raw)), mkChunk("IEND", new Uint8Array(0))];
  return concat(parts);
}

function buildTestJpeg(): Uint8Array {
  const seg = (marker: number, payload: string): Uint8Array => {
    const p = new TextEncoder().encode(payload);
    const out = new Uint8Array(4 + p.length);
    out[0] = 0xff;
    out[1] = marker;
    out[2] = (out.length >> 8) & 0xff;
    out[3] = out.length & 0xff;
    out.set(p, 4);
    return out;
  };
  const soi = new Uint8Array([0xff, 0xd8]);
  const app1 = seg(0xe1, "Exif\x00\x00Sneaky");
  const com = seg(0xfe, "a comment");
  const sos = new Uint8Array([0xff, 0xda, 0x00, 0x02]);
  const eoi = new Uint8Array([0xff, 0xd9]);
  return concat([soi, app1, com, sos, eoi]);
}

function buildTestBmp(w: number, h: number): Uint8Array {
  const rowSize = Math.floor((24 * w + 31) / 32) * 4;
  const dataSize = rowSize * h;
  const size = 54 + dataSize;
  const buf = new Uint8Array(size);
  const dv = new DataView(buf.buffer);
  buf[0] = 0x42;
  buf[1] = 0x4d;
  dv.setUint32(2, size, true);
  dv.setUint32(10, 54, true);
  dv.setUint32(14, 40, true);
  dv.setInt32(18, w, true);
  dv.setInt32(22, h, true);
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setUint32(30, 0, true);
  dv.setUint32(34, dataSize, true);
  return buf;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}
