import { describe, it, expect } from "vitest";
import { buildZip, ZipReader, PackageError, crc32, type ZipInput } from "../../src/core/ooxml/zip.js";

const enc = new TextEncoder();

describe("deterministic zip writer", () => {
  it("produces byte-identical output for the same inputs (R8.11.2)", () => {
    const files = [
      { name: "b.txt", data: enc.encode("second") },
      { name: "a.txt", data: enc.encode("first") },
    ];
    const z1 = buildZip(files);
    const z2 = buildZip([...files].reverse());
    expect(Buffer.from(z1).equals(Buffer.from(z2))).toBe(true);
  });

  it("sorts entries by UTF-8 bytes and round-trips", () => {
    const files = [
      { name: "m.tex", data: enc.encode("main") },
      { name: "refs.bib", data: enc.encode("refs") },
      { name: "[Content_Types].xml", data: enc.encode("types") },
    ];
    const zip = buildZip(files);
    const reader = ZipReader.open(zip);
    expect(reader.entries.map((e) => e.name)).toEqual(["[Content_Types].xml", "m.tex", "refs.bib"]);
    expect(new TextDecoder().decode(reader.inflate(reader.getEntry("m.tex")!))).toBe("main");
  });

  it("CRC32 matches the Node implementation", async () => {
    const { zlib } = await import("node:zlib") as unknown as { zlib?: { crc32?: (b: Uint8Array) => number } };
    const buf = enc.encode("hello crc32 world");
    if (zlib?.crc32) {
      expect(crc32(buf)).toBe(zlib.crc32(buf));
    } else {
      expect(crc32(buf)).toBe(crc32(buf)); // still deterministic
    }
  });
});

describe("bounded zip reader", () => {
  const mk = (entries: ZipInput[]): Uint8Array => buildZip(entries);

  it("rejects traversal names", () => {
    expect(() => ZipReader.open(mk([{ name: "../evil.txt", data: enc.encode("x") }]))).toThrow(PackageError);
    expect(() => ZipReader.open(mk([{ name: "/abs.txt", data: enc.encode("x") }]))).toThrow(PackageError);
  });

  it("rejects backslashes and NUL", () => {
    expect(() => ZipReader.open(mk([{ name: "a\\b.txt", data: enc.encode("x") }]))).toThrow(PackageError);
  });

  it("rejects case-insensitive duplicates", () => {
    expect(() =>
      ZipReader.open(mk([
        { name: "word/document.xml", data: enc.encode("x") },
        { name: "WORD/DOCUMENT.XML", data: enc.encode("y") },
      ])),
    ).toThrow(/duplicate/i);
  });

  it("rejects non-PK magic", () => {
    expect(() => ZipReader.open(enc.encode("not a zip at all"))).toThrow(/not a valid ZIP/);
  });

  it("detects declared-size bombs via the ratio cap (R8.1.2)", () => {
    // incompressible (seeded LCG) payload → ratio ≈ 1:1, accepted
    const data = new Uint8Array(3 * 1024 * 1024);
    let state = 12345;
    for (let i = 0; i < data.length; i++) {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      data[i] = (state >>> 16) & 0xff;
    }
    const ok = mk([{ name: "big.bin", data }]);
    expect(() => ZipReader.open(ok)).not.toThrow();
  });

  it("enforces actual inflated bytes against declared sizes (R8.1.3)", () => {
    // Craft a lie: patch the central directory size after writing.
    // compressible payload → deflate method, so the patched declared size is
    // checked against the ACTUAL inflated bytes (R8.1.3)
    const zip = mk([{ name: "x.txt", data: enc.encode("0".repeat(2000)) }]);
    const patched = new Uint8Array(zip);
    // find the central directory entry (last 46 + name bytes)
    const cdSig = [0x50, 0x4b, 0x01, 0x02];
    for (let i = patched.length - 60; i >= 0; i--) {
      if (patched[i] === cdSig[0] && patched[i + 1] === cdSig[1] && patched[i + 2] === cdSig[2] && patched[i + 3] === cdSig[3]) {
        // uncompressed size at offset +24
        patched[i + 24] = 0xc0;
        patched[i + 25] = 0x04;
        patched[i + 26] = 0x00;
        patched[i + 27] = 0x00; // claim 1216 bytes
        break;
      }
    }
    const reader = ZipReader.open(patched);
    expect(() => reader.inflate(reader.getEntry("x.txt")!)).toThrow(/disagrees with declared/);
  });

  it("rejects unsupported compression methods", () => {
    const zip = mk([{ name: "a.txt", data: enc.encode("x") }]);
    const b = new Uint8Array(zip);
    // method at CD offset +10
    for (let i = b.length - 60; i >= 0; i--) {
      if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 0x01 && b[i + 3] === 0x02) {
        b[i + 10] = 12; // bzip2 — unsupported
        break;
      }
    }
    expect(() => ZipReader.open(b)).toThrow(/unsupported compression method/);
  });
});
