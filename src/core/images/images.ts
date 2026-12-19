/**
 * Image handling (R8.6): PNG/JPEG pass through byte-identical with metadata
 * stripped (privacy, R8.6.3); BMP converts to PNG (pure JS); TIFF [VERIFY
 * upstream] falls back to the original bytes with a placeholder; EMF/WMF/SVG
 * become placeholder figures with the original stored under originals/.
 * Width comes from the drawing extent as a fraction of \linewidth, 3 decimals
 * (R8.6.2); srcRect → trim; rotation → angle.
 */

export interface ImageMeta {
  format: "png" | "jpeg" | "bmp" | "gif" | "tiff" | "svg" | "emf" | "wmf" | "unknown";
  widthPx: number | null;
  heightPx: number | null;
}

export function imageFormatOf(ext: string, bytes?: Uint8Array): ImageMeta["format"] {
  if (bytes && bytes.length >= 8) {
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return "jpeg";
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) return "bmp";
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "gif";
    if (
      (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
      (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
    ) {
      return "tiff";
    }
  }
  switch (ext.toLowerCase()) {
    case "png":
    case "jpg":
    case "jpeg":
    case "bmp":
    case "gif":
    case "tif":
    case "tiff":
    case "svg":
    case "emf":
    case "wmf":
      return ext.toLowerCase() === "jpg" ? "jpeg" : (ext.toLowerCase() === "tif" ? "tiff" : (ext as ImageMeta["format"]));
    default:
      return "unknown";
  }
}

/** Dimensions from PNG IHDR / JPEG SOFn / BMP headers. */
export function imageDimensions(bytes: Uint8Array): { w: number | null; h: number | null } {
  // PNG
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    const w = (bytes[16]! << 24) | (bytes[17]! << 16) | (bytes[18]! << 8) | bytes[19]!;
    const h = (bytes[20]! << 24) | (bytes[21]! << 16) | (bytes[22]! << 8) | bytes[23]!;
    return { w, h };
  }
  // JPEG: scan markers for SOFn
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let off = 2;
    while (off + 4 < bytes.length) {
      if (bytes[off] !== 0xff) {
        off++;
        continue;
      }
      const marker = bytes[off + 1]!;
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd9)) {
        off += 2;
        continue;
      }
      const len = (bytes[off + 2]! << 8) | bytes[off + 3]!;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        const h = (bytes[off + 5]! << 8) | bytes[off + 6]!;
        const w = (bytes[off + 7]! << 8) | bytes[off + 8]!;
        return { w, h };
      }
      off += 2 + len;
    }
    return { w: null, h: null };
  }
  // BMP (BITMAPINFOHEADER: width @18, height @22, signed)
  if (bytes.length > 26 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const rd32 = (o: number) => bytes[o]! | (bytes[o + 1]! << 8) | (bytes[o + 2]! << 16) | (bytes[o + 3]! << 24);
    const w = Math.abs(rd32(18));
    const h = Math.abs(rd32(22));
    return { w, h };
  }
  return { w: null, h: null };
}

/* ----------------------------------------------------- metadata stripping -- */

/**
 * Rebuild a PNG keeping only structural chunks (IHDR, PLTE, tRNS, IDAT, IEND,
 * and critical/colour chunks); drops text/metadata chunks (tEXt, zTXt, iTXt,
 * tIME, eXIf, pHYs keep? pHYs is DPI — keep it) (R8.6.3).
 */
export function stripPngMetadata(bytes: Uint8Array): Uint8Array {
  const KEEP = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND", "pHYs", "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "bKGD"]);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let off = 8;
  const chunks: Uint8Array[] = [bytes.slice(0, 8)];
  while (off + 12 <= bytes.length) {
    const len = dv.getUint32(off);
    const type = String.fromCharCode(bytes[off + 4]!, bytes[off + 5]!, bytes[off + 6]!, bytes[off + 7]!);
    if (off + 12 + len > bytes.length) return bytes; // corrupt; return original
    if (KEEP.has(type)) {
      chunks.push(bytes.slice(off, off + 12 + len));
    }
    if (type === "IEND") break;
    off += 12 + len;
  }
  return concat(chunks);
}

/** JPEG segments to keep; APP1 (EXIF), APP2…, APP13 (IPTC), COM are dropped. */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  const out: Uint8Array[] = [];
  let off = 0;
  // SOI
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    out.push(bytes.slice(0, 2));
    off = 2;
  } else {
    return bytes;
  }
  while (off + 4 < bytes.length) {
    if (bytes[off] !== 0xff) {
      off++;
      continue;
    }
    const marker = bytes[off + 1]!;
    if (marker === 0xd9) {
      out.push(bytes.slice(off, off + 2)); // EOI
      break;
    }
    if (marker === 0xda) {
      // SOS: scan data follows to EOI — copy verbatim
      out.push(bytes.slice(off));
      break;
    }
    const len = (bytes[off + 2]! << 8) | bytes[off + 3]!;
    const isApp = marker >= 0xe0 && marker <= 0xef;
    const isCom = marker === 0xfe;
    const keep = !isApp && !isCom;
    if (keep) out.push(bytes.slice(off, off + 2 + len));
    off += 2 + len;
  }
  return concat(out);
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

/* ----------------------------------------------------------- BMP → PNG -- */

const CRC_TABLE_PNG = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function pngCrc(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE_PNG[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Convert a 24/32-bit uncompressed (BI_RGB) BMP to PNG; `deflate` must be zlib-wrapped (PNG IDAT contract). */
export function bmpToPng(bytes: Uint8Array, deflate: (d: Uint8Array) => Uint8Array): Uint8Array | null {
  if (bytes.length < 54 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) return null;
  const rd32 = (o: number) => bytes[o]! | (bytes[o + 1]! << 8) | (bytes[o + 2]! << 16) | (bytes[o + 3]! << 24);
  const rd16 = (o: number) => bytes[o]! | (bytes[o + 1]! << 8);
  const dataOffset = rd32(10);
  const width = rd32(18);
  const heightRaw = rd32(22);
  const bottomUp = heightRaw > 0;
  const height = Math.abs(heightRaw);
  const bpp = rd16(28);
  const compression = rd32(30);
  if (compression !== 0 && !(compression === 3 && bpp === 32)) return null;
  if (bpp !== 24 && bpp !== 32) return null;
  const rowSize = Math.floor((bpp * width + 31) / 32) * 4;
  if (dataOffset + rowSize * height > bytes.length) return null;
  // raw RGBA rows (top-down), filter byte 0 per row
  const raw = new Uint8Array(height * (1 + width * 4));
  let o = 0;
  for (let y = 0; y < height; y++) {
    const srcY = bottomUp ? height - 1 - y : y;
    const rowStart = dataOffset + srcY * rowSize;
    raw[o++] = 0; // filter none
    for (let x = 0; x < width; x++) {
      const p = rowStart + x * (bpp / 8);
      const b = bytes[p]!;
      const g = bytes[p + 1]!;
      const r = bytes[p + 2]!;
      const a = bpp === 32 ? bytes[p + 3]! : 255;
      raw[o++] = r;
      raw[o++] = g;
      raw[o++] = b;
      raw[o++] = a;
    }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width);
  dv.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  const idat = deflate(raw);
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const dvv = new DataView(out.buffer);
    dvv.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    const crcInput = new Uint8Array(4 + data.length);
    for (let i = 0; i < 4; i++) crcInput[i] = type.charCodeAt(i);
    crcInput.set(data, 4);
    dvv.setUint32(8 + data.length, pngCrc(crcInput));
    return out;
  };
  return concat([signature, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))]);
}

/* ------------------------------------------------------------ geometry -- */

const EMU_PER_INCH = 914400;

/**
 * Drawing extent → \includegraphics width as a fraction of \linewidth,
 * 3 decimals (R8.6.2). Assumes an A4 text width of ~14.5 cm for the
 * relative-size computation (the fraction is relative, not absolute).
 */
export function extentToWidthFraction(widthEmu: number): number | null {
  if (widthEmu <= 0) return null;
  const inches = widthEmu / EMU_PER_INCH;
  // 6.5 in ≈ typical manuscript text width
  const fraction = inches / 6.5;
  if (fraction <= 0 || fraction > 4) return null;
  return Math.round(fraction * 1000) / 1000;
}

/** srcRect (per-100k units) → graphicx trim in relative units (left, bottom, right, top). */
export function srcRectToTrim(srcRect: { l: number; t: number; r: number; b: number }): { l: number; t: number; r: number; b: number } | null {
  const k = 100000;
  const l = srcRect.l / k;
  const t = srcRect.t / k;
  const r = srcRect.r / k;
  const b = srcRect.b / k;
  if (l === 0 && t === 0 && r === 0 && b === 0) return null;
  if (l < 0 || t < 0 || r < 0 || b < 0 || l + r >= 1 || t + b >= 1) return null;
  return { l, t, r, b };
}
