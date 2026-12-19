/** Generate the OmniTeX icon set: PNGs (Tauri sizes + marketing 1024),
 *  Windows .ico, macOS .icns — all from the single master PNG
 *  (assets/omnitex-icon.png, produced from the author's artwork by
 *  flood-fill alpha extraction — see the 2026-12 icon update commit). */
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

let sharp, pngToIco;
try {
  sharp = (await import("sharp")).default;
  pngToIco = (await import("png-to-ico")).default;
} catch {
  console.error("This one-off generator needs: npm i -D sharp png-to-ico");
  process.exit(1);
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "assets", "omnitex-icon.png");
const OUT = join(ROOT, "src-tauri", "icons");
const APP = join(ROOT, "app");
if (!existsSync(SRC)) {
  console.error(`Master icon not found: ${SRC}`);
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
mkdirSync(APP, { recursive: true });

async function png(size) {
  return sharp(SRC)
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();
}

const tauriSizes = [
  ["32x32.png", 32],
  ["64x64.png", 64],
  ["128x128.png", 128],
  ["128x128@2x.png", 256],
  ["256x256.png", 256],
  ["512x512.png", 512],
  ["icon.png", 1024],
];

const bufs = new Map();
for (const [, size] of tauriSizes) {
  if (!bufs.has(size)) bufs.set(size, await png(size));
}
for (const [name, size] of tauriSizes) {
  writeFileSync(join(OUT, name), bufs.get(size));
  console.log("wrote", name, bufs.get(size).length, "bytes");
}

// app UI header logo — 256px PNG derived from the master
writeFileSync(join(APP, "omnitex-icon.png"), await png(256));
console.log("wrote app/omnitex-icon.png");


// ---- Windows .ico (16/24/32/48/64/128/256)
const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const icoPngs = [];
for (const s of icoSizes) {
  if (!bufs.has(s)) bufs.set(s, await png(s));
  icoPngs.push(bufs.get(s));
}
const ico = await pngToIco(icoPngs);
writeFileSync(join(OUT, "icon.ico"), ico);
console.log("wrote icon.ico", ico.length, "bytes");

// ---- macOS .icns (PNG-based entries)
const ICNS_ENTRIES = [
  ["icp4", 16], ["ic11", 32], ["icp5", 32], ["ic12", 64],
  ["ic07", 128], ["ic13", 256], ["ic08", 256], ["ic14", 512],
  ["ic09", 512], ["ic10", 1024],
];
const seen = new Set();
const chunks = [];
let total = 8;
for (const [type, size] of ICNS_ENTRIES) {
  if (seen.has(type)) continue;
  seen.add(type);
  if (!bufs.has(size)) bufs.set(size, await png(size));
  const data = bufs.get(size);
  const head = Buffer.alloc(8);
  head.write(type, 0, "ascii");
  head.writeUInt32BE(data.length + 8, 4);
  chunks.push(head, data);
  total += 8 + data.length;
}
const icns = Buffer.concat([Buffer.from("icns", "ascii"), Buffer.alloc(4), ...chunks]);
icns.writeUInt32BE(total, 4);
writeFileSync(join(OUT, "icon.icns"), icns);
console.log("wrote icon.icns", icns.length, "bytes");
