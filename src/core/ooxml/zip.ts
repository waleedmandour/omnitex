/**
 * Bounded ZIP reader + deterministic ZIP writer (R8.1, R8.11.3).
 *
 * Reader: parses the central directory WITHOUT inflating (R8.1.2), rejects
 * unsafe archives (encrypted entries, unknown methods, symlink attributes,
 * traversal names, absolute/drive-letter paths, backslashes, NUL bytes,
 * case-insensitive duplicate names, declared-size/ratio bombs), then inflates
 * entries through zlib with a hard maxOutputLength and a running total-bytes
 * counter (R8.1.3) because declared sizes can lie.
 *
 * Writer: reproducible by construction (R8.11.2/R8.11.3) — entries sorted by
 * UTF-8 bytes, timestamps fixed to 1980-01-01 00:00:00, permissions fixed to
 * 0644, one pinned compressor (deflate, level 6), UTF-8 name flag, no extra
 * fields, no comments. Two exports of the same project produce identical bytes.
 */

import { inflateRawSync, deflateRawSync } from "node:zlib";
import { OOXML_LIMITS } from "./limits.js";

export type ZipEntryMethod = 0 | 8; // stored | deflate

export interface ZipEntryInfo {
  name: string;
  method: ZipEntryMethod;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  /** Offset of the local file header in the archive. */
  localHeaderOffset: number;
  /** Data offset (after local header + name + extra). */
  dataOffset: number;
  flags: number;
}

export class PackageError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = "PackageError";
  }
}

/* ---------------------------------------------------------------- CRC32 -- */

let CRC_TABLE: Uint32Array | null = null;
function crcTable(): Uint32Array {
  if (CRC_TABLE) return CRC_TABLE;
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  CRC_TABLE = t;
  return t;
}

export function crc32(buf: Uint8Array): number {
  const t = crcTable();
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/* ---------------------------------------------------------------- Reader -- */

const EOCD_SIG = 0x06054b50;
const EOCD64_SIG = 0x06064b50;
const EOCD64_LOCATOR_SIG = 0x07064b50;
const CD_ENTRY_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;

export class ZipReader {
  readonly entries: ZipEntryInfo[] = [];
  private readonly buf: Uint8Array;
  private totalInflated = 0;
  private readonly entrySet = new Map<string, ZipEntryInfo>();

  private constructor(buf: Uint8Array) {
    this.buf = buf;
  }

  /** Parse and preflight a ZIP archive. Throws PackageError with a typed code. */
  static open(bytes: Uint8Array): ZipReader {
    if (bytes.length > OOXML_LIMITS.maxFileBytes) {
      throw new PackageError(
        `file exceeds the ${Math.round(OOXML_LIMITS.maxFileBytes / 1024 / 1024)} MiB limit`,
        "E_FILE_TOO_LARGE",
      );
    }
    const r = new ZipReader(bytes);
    r.readCentralDirectory();
    return r;
  }

  private u32(off: number): number {
    return (this.buf[off]! | (this.buf[off + 1]! << 8) | (this.buf[off + 2]! << 16) | (this.buf[off + 3]! << 24)) >>> 0;
  }

  private u16(off: number): number {
    return this.buf[off]! | (this.buf[off + 1]! << 8);
  }

  private findEocd(): { cdOffset: number; cdSize: number; totalEntries: number } {
    const minEocd = 22;
    let eocd = -1;
    for (let i = this.buf.length - minEocd; i >= Math.max(0, this.buf.length - minEocd - 65535 - 22); i--) {
      if (this.u32(i) === EOCD_SIG) {
        eocd = i;
        break;
      }
    }
    if (eocd === -1) {
      throw new PackageError("not a valid ZIP archive (no end-of-central-directory)", "E_NOT_ZIP");
    }
    let cdOffset = this.u32(eocd + 16);
    let cdSize = this.u32(eocd + 12);
    let totalEntries = this.u16(eocd + 10);
    // ZIP64: locate the 64-bit EOCD via the locator that precedes the EOCD.
    if (cdOffset === 0xffffffff || cdSize === 0xffffffff || totalEntries === 0xffff) {
      const loc = eocd - 20;
      if (loc >= 0 && this.u32(loc) === EOCD64_LOCATOR_SIG) {
        const eocd64Offset = Number(this.readU64(loc + 8));
        if (this.u32(eocd64Offset) !== EOCD64_SIG) {
          throw new PackageError("corrupt ZIP64 end-of-central-directory", "E_ZIP64_CORRUPT");
        }
        totalEntries = Number(this.readU64(eocd64Offset + 32));
        cdSize = Number(this.readU64(eocd64Offset + 40));
        cdOffset = Number(this.readU64(eocd64Offset + 48));
      } else {
        throw new PackageError("ZIP64 archive is missing its 64-bit EOCD", "E_ZIP64_CORRUPT");
      }
    }
    if (totalEntries > OOXML_LIMITS.maxEntries) {
      throw new PackageError(
        `archive has ${totalEntries} entries; the limit is ${OOXML_LIMITS.maxEntries}`,
        "E_TOO_MANY_ENTRIES",
      );
    }
    if (cdOffset + cdSize > this.buf.length) {
      throw new PackageError("central directory lies outside the file (truncated or crafted)", "E_CD_CORRUPT");
    }
    return { cdOffset, cdSize, totalEntries };
  }

  private readU64(off: number): bigint {
    const lo = BigInt(this.u32(off));
    const hi = BigInt(this.u32(off + 4));
    return (hi << 32n) | lo;
  }

  private readCentralDirectory(): void {
    const { cdOffset, cdSize, totalEntries } = this.findEocd();
    void cdSize;
    let off = cdOffset;
    let declaredTotal = 0;
    for (let i = 0; i < totalEntries; i++) {
      if (off + 46 > this.buf.length || this.u32(off) !== CD_ENTRY_SIG) {
        throw new PackageError("corrupt central directory entry", "E_CD_CORRUPT");
      }
      const entryStart = off;
      const flags = this.u16(off + 8);
      const method = this.u16(off + 10);
      const crc = this.u32(off + 16);
      const cSize = this.u32(off + 20);
      const uSize = this.u32(off + 24); // uncompressed size sits at +24 (+28 is the name length)
      const fnameLen = this.u16(off + 28);
      const extraLen = this.u16(off + 30);
      const commentLen = this.u16(off + 32);
      const externalAttrs = this.u32(off + 38);
      const lfhOffset = this.u32(off + 42);
      const nameBytes = this.buf.slice(off + 46, off + 46 + fnameLen);
      const name = new TextDecoder("utf-8", { fatal: true }).decode(nameBytes);
      off += 46 + fnameLen + extraLen + commentLen;

      if (name.includes("\0")) {
        throw new PackageError(`entry name contains a NUL byte: ${JSON.stringify(name.slice(0, 40))}`, "E_BAD_NAME");
      }
      if (name.includes("\\")) {
        throw new PackageError(`entry name contains a backslash: ${JSON.stringify(name.slice(0, 40))}`, "E_BAD_NAME");
      }
      if (/^[A-Za-z]:/.test(name) || name.startsWith("/")) {
        throw new PackageError(`entry name is absolute or drive-lettered: ${JSON.stringify(name.slice(0, 40))}`, "E_BAD_NAME");
      }
      const segs = name.split("/");
      if (segs.includes("..") || segs.includes(".")) {
        throw new PackageError(`entry name contains path traversal: ${JSON.stringify(name.slice(0, 40))}`, "E_BAD_NAME");
      }
      // symlinks (Unix host in high byte of version-made-by)
      const hostSystem = this.buf[entryStart + 5]!; // version-made-by high byte
      const mode = (externalAttrs >>> 16) & 0o170000;
      if (hostSystem === 3 && mode === 0o120000) {
        throw new PackageError(`entry is a symlink: ${JSON.stringify(name.slice(0, 40))}`, "E_SYMLINK");
      }
      if ((flags & 0x0001) !== 0) {
        throw new PackageError(`entry is encrypted: ${name.slice(0, 40)}`, "E_ENCRYPTED");
      }
      if (method !== 0 && method !== 8) {
        throw new PackageError(`entry uses unsupported compression method ${method}: ${name.slice(0, 40)}`, "E_METHOD");
      }
      // case-insensitive duplicate names
      const lower = name.toLowerCase();
      if (this.entrySet.has(lower)) {
        throw new PackageError(`duplicate entry name (case-insensitive): ${name.slice(0, 40)}`, "E_DUPLICATE_NAME");
      }
      // declared-size bomb checks (R8.1.2) — before inflating anything
      if (uSize > OOXML_LIMITS.ratioCheckThresholdBytes && method === 8 && cSize > 0) {
        const ratio = uSize / cSize;
        if (ratio > OOXML_LIMITS.maxRatio) {
          throw new PackageError(
            `entry compression ratio ${Math.round(ratio)}:1 exceeds the ${OOXML_LIMITS.maxRatio}:1 limit: ${name.slice(0, 40)}`,
            "E_RATIO_BOMB",
          );
        }
      }
      const perEntryCap = this.capFor(name);
      if (uSize > perEntryCap) {
        throw new PackageError(
          `entry declared size ${uSize} exceeds the per-part limit ${perEntryCap}: ${name.slice(0, 40)}`,
          "E_PART_TOO_LARGE",
        );
      }
      declaredTotal += uSize;
      if (declaredTotal > OOXML_LIMITS.maxTotalInflatedBytes) {
        throw new PackageError("declared total inflated size exceeds the 1 GiB limit", "E_TOTAL_TOO_LARGE");
      }
      const dataOffset = this.localDataOffset(lfhOffset, fnameLen);
      const info: ZipEntryInfo = {
        name,
        method: method,
        crc32: crc,
        compressedSize: cSize,
        uncompressedSize: uSize,
        localHeaderOffset: lfhOffset,
        dataOffset,
        flags,
      };
      this.entries.push(info);
      this.entrySet.set(lower, info);
    }
  }

  /** Per-entry inflated cap based on part type (R8.1.2). */
  private capFor(name: string): number {
    const lower = name.toLowerCase();
    if (/\.(xml|rels)$/.test(lower) || lower.endsWith(".rels")) return OOXML_LIMITS.maxXmlPartBytes;
    if (lower.startsWith("word/media/") || lower.startsWith("ppt/media/") || lower.startsWith("xl/media/")) {
      return OOXML_LIMITS.maxMediaBytes;
    }
    if (/\.(png|jpe?g|gif|bmp|tiff?|emf|wmf|svg|webp|bin|opf|zip)$/.test(lower)) return OOXML_LIMITS.maxMediaBytes;
    return OOXML_LIMITS.maxPartBytes;
  }

  /** Verify the local header and return the start offset of the entry data. */
  private localDataOffset(lfhOffset: number, fnameLen: number): number {
    if (lfhOffset + 30 > this.buf.length || this.u32(lfhOffset) !== LFH_SIG) {
      throw new PackageError("corrupt local file header", "E_LFH_CORRUPT");
    }
    const localNameLen = this.u16(lfhOffset + 26);
    const localExtraLen = this.u16(lfhOffset + 28);
    if (localNameLen !== fnameLen) {
      throw new PackageError("local header name length disagrees with central directory", "E_LFH_CORRUPT");
    }
    return lfhOffset + 30 + localNameLen + localExtraLen;
  }

  /**
   * Inflate one entry with hard caps (R8.1.3). Enforces the declared-size cap
   * on ACTUAL bytes via zlib maxOutputLength and a running total counter.
   */
  inflate(entry: ZipEntryInfo): Uint8Array {
    if (this.totalInflated + entry.uncompressedSize > OOXML_LIMITS.maxTotalInflatedBytes) {
      throw new PackageError("total inflated bytes exceed the 1 GiB limit", "E_TOTAL_TOO_LARGE");
    }
    const cap = this.capFor(entry.name);
    const raw = this.buf.slice(entry.dataOffset, entry.dataOffset + entry.compressedSize);
    let out: Uint8Array;
    if (entry.method === 0) {
      if (raw.length !== entry.uncompressedSize) {
        throw new PackageError(`stored entry length mismatch: ${entry.name.slice(0, 40)}`, "E_SIZE_MISMATCH");
      }
      out = raw;
    } else {
      try {
        out = inflateRawSync(raw, { maxOutputLength: cap });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        throw new PackageError(
          `inflation failed or exceeded the per-part cap: ${entry.name.slice(0, 40)} (${msg})`,
          "E_INFLATE",
        );
      }
    }
    if (out.length !== entry.uncompressedSize) {
      throw new PackageError(
        `actual inflated size ${out.length} disagrees with declared ${entry.uncompressedSize}`,
        "E_SIZE_MISMATCH",
      );
    }
    const actualCrc = crc32(out);
    if (actualCrc !== entry.crc32) {
      throw new PackageError(`CRC mismatch for ${entry.name.slice(0, 40)} (archive is damaged)`, "E_CRC");
    }
    this.totalInflated += out.length;
    return out;
  }

  /** Inflate and UTF-8 decode one entry. */
  inflateText(entry: ZipEntryInfo): string {
    return new TextDecoder("utf-8", { fatal: true }).decode(this.inflate(entry));
  }

  get totalInflatedBytes(): number {
    return this.totalInflated;
  }

  getEntry(name: string): ZipEntryInfo | null {
    return this.entrySet.get(name.toLowerCase()) ?? null;
  }

  /** Case-insensitive lookup ignoring a leading prefix (e.g. "word/"). */
  findEntry(predicate: (name: string) => boolean): ZipEntryInfo | null {
    for (const e of this.entries) if (predicate(e.name)) return e;
    return null;
  }
}

/* ---------------------------------------------------------------- Writer -- */

export interface ZipInput {
  name: string;
  data: Uint8Array;
}

/** Fixed DOS timestamp: 1980-01-01 00:00:00 (R8.11.3). */
const DOS_TIME = 0;
const DOS_DATE = ((1980 - 1980) << 9) | (1 << 5) | 1;
const VERSION_MADE_BY = (3 << 8) | 20; // Unix, spec 2.0
const VERSION_NEEDED = 20;
const EXTERNAL_ATTRS = 0o100644 << 16; // fixed 0644 permissions

/**
 * Build a reproducible ZIP: entries sorted by UTF-8 bytes, fixed timestamp,
 * fixed permissions, deflate level 6, UTF-8 name flag, no extra fields.
 */
export function buildZip(inputs: ZipInput[]): Uint8Array {
  const sorted = [...inputs].sort((a, b) => Buffer.compare(Buffer.from(a.name, "utf8"), Buffer.from(b.name, "utf8")));
  const nameSet = new Set<string>();
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const input of sorted) {
    if (nameSet.has(input.name.toLowerCase())) {
      throw new PackageError(`duplicate output entry: ${input.name}`, "E_DUPLICATE_NAME");
    }
    nameSet.add(input.name.toLowerCase());
    validateOutputName(input.name);
    const nameBytes = enc.encode(input.name);
    const crc = crc32(input.data);
    const deflated = deflateRawSync(input.data, { level: 6 });
    const useDeflate = deflated.length < input.data.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : input.data;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const dv = new DataView(lfh.buffer);
    dv.setUint32(0, LFH_SIG, true);
    dv.setUint16(4, VERSION_NEEDED, true);
    dv.setUint16(6, 0x0800, true); // UTF-8 name flag
    dv.setUint16(8, method, true);
    dv.setUint16(10, DOS_TIME, true);
    dv.setUint16(12, DOS_DATE, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, payload.length, true);
    dv.setUint32(22, input.data.length, true);
    dv.setUint16(26, nameBytes.length, true);
    dv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);
    locals.push(lfh, payload);

    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, CD_ENTRY_SIG, true);
    cv.setUint16(4, VERSION_MADE_BY, true);
    cv.setUint16(6, VERSION_NEEDED, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, DOS_TIME, true);
    cv.setUint16(14, DOS_DATE, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, input.data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, EXTERNAL_ATTRS, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    centrals.push(cd);

    offset += lfh.length + payload.length;
  }

  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, EOCD_SIG, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, sorted.length, true);
  ev.setUint16(10, sorted.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const total = offset + centralSize + 22;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const part of [...locals, ...centrals, eocd]) {
    out.set(part, pos);
    pos += part.length;
  }
  return out;
}

function validateOutputName(name: string): void {
  if (name.startsWith("/") || /^[A-Za-z]:/.test(name) || name.includes("..") || name.includes("\\")) {
    throw new PackageError(`unsafe output entry name: ${name}`, "E_BAD_NAME");
  }
}
