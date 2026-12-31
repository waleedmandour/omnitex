/**
 * User-uploaded template import (Phase 4, items 21–25).
 *
 * Accepts a publisher .zip (or a bare .cls/.sty/.bst plus an optional sample
 * .tex assembled by the caller) and produces a deterministic profile:
 * class, options, engine, bibliography system, front-matter macro family and
 * the slot mapping — with a SHA-256 per file. Safety (item 22):
 *   - the ZIP reader's size/ratio/entry caps are the boundary (E6/E14);
 *   - an extension allow-list, path-traversal guard and name blacklist
 *     (latexmkrc runs Perl; scripts and executables are never used);
 *   - unknown classes keep the sample preamble and fill mapped slots —
 *     anything unmapped is flagged, never guessed (P4).
 */

import { ZipReader, PackageError } from "../ooxml/zip.js";
import { sha256HexSync } from "../util/misc.js";

export type TemplateFamily = "sn-jnl" | "elsarticle" | "acmart" | "interact" | "generic";

export interface TemplateFile {
  name: string;
  sha256: string;
  bytes: Uint8Array;
  role: "class" | "bibstyle" | "sample" | "support";
}

export interface RejectedFile {
  name: string;
  reason: string;
}

export interface SlotMapping {
  slot: "title" | "authors" | "affiliations" | "abstract" | "keywords" | "body" | "references";
  /** The macro/construct the mapping is based on, e.g. "\\title{…}". */
  source: string;
  status: "mapped" | "flagged";
}

export interface TemplateProfile {
  format: 1;
  id: string;
  name: string;
  family: TemplateFamily;
  /** Front-matter macro style the renderer drives (family for known classes). */
  frontMatterMacros: "generic" | "acmart" | "elsarticle" | "sn-jnl" | "interact";
  documentclass: string;
  engine: "pdflatex" | "xelatex";
  packages: string[];
  bibliography: "natbib-numeric" | "natbib-authoryear" | "class-native" | "inline-text";
  bstFile: string | null;
  classSetsBibliographystyle: boolean;
  /** Sample preamble lines kept verbatim (unknown classes, item 25). */
  preambleLines: string[];
  files: Array<{ name: string; sha256: string; role: TemplateFile["role"] }>;
  rejected: RejectedFile[];
  mappings: SlotMapping[];
  notes: string[];
}

export interface ImportResult {
  profile: TemplateProfile;
  files: TemplateFile[];
}

/** Extensions that may enter the export (item 22 allow-list). */
const ALLOWED_EXT = /\.(cls|sty|bst|clo|def|fd|cfg|tex|bib|lbx|cbx|dbx|bbx|md|txt|glo|ist|nls|map|tfm|vf|otf|ttf|pfb|enc|lan|sfd|dic)$/i;

/** Names that are never executed or copied — latexmkrc runs Perl (item 22). */
const FORBIDDEN_NAMES = /^(latexmkrc|latexmkrc\.tex|\.latexmkrc|latexmk\.pl|makefile|gnumakefile|.*\.(sh|pl|py|exe|bat|cmd|com|msi|dll|so|dynlib|jar))$/i;

/** Known template families by class file name. */
const FAMILY_BY_CLASS: Record<string, TemplateFamily> = {
  "sn-jnl": "sn-jnl",
  elsarticle: "elsarticle",
  acmart: "acmart",
  interact: "interact",
};

/** Reference styles that imply author–year rendering with natbib. */
const AUTHORYEAR_BST_HINT = /(apa|apacite|harv|chicago|nameyear|authoryear|sn-basic|sn-nature|interactapasort)/i;

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "template"
  );
}

function roleOf(name: string): TemplateFile["role"] {
  const lower = name.toLowerCase();
  if (lower.endsWith(".cls")) return "class";
  if (lower.endsWith(".bst")) return "bibstyle";
  if (lower.endsWith(".tex")) return "sample";
  return "support";
}

export class TemplateImportError extends Error {
  constructor(
    message: string,
    readonly code: string,
  ) {
    super(message);
  }
}

/** Analyse a publisher .zip and build the profile (items 21–23). */
export function importTemplateZip(zipBytes: Uint8Array, displayName?: string): ImportResult {
  let reader: ZipReader;
  try {
    reader = ZipReader.open(zipBytes);
  } catch (e) {
    if (e instanceof PackageError) throw new TemplateImportError(e.message, e.code);
    throw e;
  }

  const files: TemplateFile[] = [];
  const rejected: RejectedFile[] = [];
  const seen = new Map<string, TemplateFile>();

  for (const entry of reader.entries) {
    const name = entry.name.replace(/\\/g, "/");
    // path traversal guard: keep everything inside the template root
    if (name.startsWith("/") || name.includes("../") || name.includes("//")) {
      rejected.push({ name, reason: "unsafe path (outside the template folder) — rejected" });
      continue;
    }
    if (FORBIDDEN_NAMES.test(name.split("/").pop() ?? name)) {
      rejected.push({
        name,
        reason: name.toLowerCase().includes("latexmk")
          ? "latexmkrc files run Perl and are never used by OmniTeX — rejected"
          : "executable/script files are never used by OmniTeX — rejected",
      });
      continue;
    }
    if (!ALLOWED_EXT.test(name)) {
      rejected.push({ name, reason: `file type not used by LaTeX projects (.${name.split(".").pop() ?? "?"}) — skipped` });
      continue;
    }
    const bytes = reader.inflate(entry);
    const file: TemplateFile = { name, sha256: sha256HexSync(bytes), bytes, role: roleOf(name) };
    // case-insensitive duplicate names: keep the first deterministic winner
    const key = name.toLowerCase();
    const existing = seen.get(key);
    if (existing) {
      rejected.push({ name, reason: "duplicate of an earlier entry with the same name — first one kept" });
      continue;
    }
    seen.set(key, file);
    files.push(file);
  }

  if (!files.some((f) => f.role === "class")) {
    throw new TemplateImportError(
      "the archive contains no .cls class file — import a publisher template zip (or a bare .cls plus sample .tex)",
      "E_NO_CLASS",
    );
  }

  // sample .tex: prefer one that loads the class
  const clsName = files.find((f) => f.role === "class")!.name.split("/").pop()!.replace(/\.cls$/i, "");
  const samples = files.filter((f) => f.role === "sample");
  const sample =
    samples.find((f) => new TextDecoder().decode(f.bytes).includes(`{${clsName}}`)) ??
    samples[0] ??
    null;
  const sampleText = sample ? new TextDecoder().decode(sample.bytes) : "";

  const detected = detectFromSample(sampleText, clsName);
  const family = FAMILY_BY_CLASS[clsName.toLowerCase()] ?? "generic";

  const profile: TemplateProfile = {
    format: 1,
    id: slugify(displayName ?? clsName),
    name: displayName ?? clsName,
    family,
    frontMatterMacros: family,
    documentclass: detected.documentclass,
    engine: detected.engine,
    packages: detected.packages,
    bibliography: detected.bibliography,
    bstFile: detected.bstFile,
    classSetsBibliographystyle: detected.classSetsBibliographystyle,
    preambleLines: detected.preambleLines,
    files: files.map((f) => ({ name: f.name, sha256: f.sha256, role: f.role })),
    rejected,
    mappings: detectMappings(sampleText, family),
    notes: detected.notes,
  };
  return { profile, files };
}

interface SampleDetection {
  documentclass: string;
  engine: "pdflatex" | "xelatex";
  packages: string[];
  bibliography: TemplateProfile["bibliography"];
  bstFile: string | null;
  classSetsBibliographystyle: boolean;
  preambleLines: string[];
  notes: string[];
}

function detectFromSample(sampleText: string, clsName: string): SampleDetection {
  const notes: string[] = [];
  const text = sampleText.replace(/\r\n/g, "\n");
  // \documentclass[opts]{class} — from the sample when present
  const dcMatch = text.match(/^[ \t]*\\documentclass(\[[^\]]*\])?\{([^}]*)\}/m);
  const documentclass = dcMatch
    ? `\\documentclass${dcMatch[1] ?? ""}{${dcMatch[2]!.trim()}}`
    : `\\documentclass{${clsName}}`;
  if (!dcMatch) notes.push(`No \\documentclass found in the sample — \\documentclass{${clsName}} assumed.`);

  // engine: fontspec/xelatex markers flip to XeLaTeX (Arabic rule still applies)
  const engine: "pdflatex" | "xelatex" = /\b(fontspec|xelatex|arabxetex|polyglossia)\b/i.test(text) ? "xelatex" : "pdflatex";

  // packages: every \usepackage line of the preamble, kept verbatim (item 25)
  const packages: string[] = [];
  const preambleLines: string[] = [];
  const bodyStart = text.search(/^\\begin\{document\}/m);
  const preamble = bodyStart >= 0 ? text.slice(0, bodyStart) : text;
  for (const line of preamble.split("\n")) {
    if (/^\s*\\usepackage(\[[^\]]*\])?\{[^}]+\}/.test(line)) {
      preambleLines.push(line.trim());
      const m = line.match(/\\usepackage(?:\[[^\]]*\])?\{([^}]+)\}/)!;
      for (const p of m[1]!.split(",")) packages.push(p.trim());
    }
  }

  // bibliography system
  const usesNatbib = packages.includes("natbib");
  const styleMatch = text.match(/^[ \t]*\\bibliographystyle\{([^}]+)\}/m);
  let bstFile: string | null = styleMatch ? styleMatch[1]!.trim() : null;
  // sn-jnl v3 sets \bibliographystyle from the class option and the sample
  // contains none (verified against template v3)
  const classSetsBibliographystyle = !styleMatch && clsName.toLowerCase() === "sn-jnl";
  let bibliography: TemplateProfile["bibliography"] = "natbib-numeric";
  if (clsName.toLowerCase() === "acmart") {
    bibliography = "class-native";
    bstFile = bstFile ?? "ACM-Reference-Format";
  } else if (clsName.toLowerCase() === "sn-jnl") {
    bibliography = usesNatbib ? "natbib-authoryear" : "class-native";
    bstFile = bstFile ?? "sn-basic";
  } else if (usesNatbib) {
    bibliography = bstFile && AUTHORYEAR_BST_HINT.test(bstFile) ? "natbib-authoryear" : "natbib-numeric";
  } else {
    bibliography = "natbib-numeric";
    notes.push("The sample does not load natbib — citations are emitted with natbib and \\bibliographystyle.");
  }

  return { documentclass, engine, packages, bibliography, bstFile, classSetsBibliographystyle, preambleLines, notes };
}

/** Slot mapping for the review screen (items 24/25). */
function detectMappings(sampleText: string, family: TemplateFamily): SlotMapping[] {
  const t = sampleText;
  const has = (re: RegExp): boolean => re.test(t);
  const mapping: SlotMapping[] = [
    { slot: "title", source: "\\title{…}", status: has(/\\title\s*\{/) ? "mapped" : "flagged" },
    { slot: "authors", source: family === "sn-jnl" ? "\\author*{\\fnm{}\\sur{}}" : "\\author[…]{…}", status: has(/\\author\s*\*?\s*[[{]/) ? "mapped" : "flagged" },
    {
      slot: "affiliations",
      source: family === "sn-jnl" ? "\\affil[n]{\\orgname{}, \\orgaddress{…}}" : family === "elsarticle" ? "\\affiliation[n]{organization={…}}" : "\\affiliation{\\institution{}, \\country{}}",
      status: has(/\\affil\s*\*?\s*[[{]|\\affiliation\s*\*?\s*[[{]/) ? "mapped" : "flagged",
    },
    { slot: "abstract", source: "\\begin{abstract}", status: has(/\\begin\{abstract\}|\\abstract\s*\{/) ? "mapped" : "flagged" },
    {
      slot: "keywords",
      source: family === "interact" ? "\\begin{keywords}" : family === "elsarticle" ? "\\begin{keyword} … \\sep" : "\\keywords{…}",
      status: has(/\\begin\{keywords?\}|\\keywords\s*\{/) ? "mapped" : "flagged",
    },
    { slot: "body", source: "\\section{…} paragraphs", status: "mapped" },
    { slot: "references", source: "\\bibliography{refs}", status: "mapped" },
  ];
  return mapping;
}

/** The manifest a stored profile drives (renderer target). */
export interface TemplateManifestInput {
  id: string;
  name: string;
  profile: TemplateProfile;
}

export function templateTargetDocumentclass(profile: TemplateProfile): string {
  return profile.documentclass;
}
