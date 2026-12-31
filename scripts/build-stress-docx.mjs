/**
 * Phase 5 item 31 (CI): write the stress-test manuscript to an output path
 * for the compile-real-engines job. Usage: npx tsx scripts/build-stress-docx.mjs <out.docx>
 */

import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const out = process.argv[2] ?? "build/stress.docx";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const { stressManuscriptBytes } = await import(
  pathToFileURL(join(ROOT, "tests", "helpers", "stress-docx.js")).href
);
writeFileSync(out, Buffer.from(stressManuscriptBytes()));
console.log(`wrote ${out} (${stressManuscriptBytes().length} bytes)`);
