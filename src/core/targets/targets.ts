/**
 * Target adapters (R8.8). Each target is a template family with a manifest:
 * engine, document class, package set, bibliography backend, front-matter
 * macro style. Classes are NOT bundled unless licence evidence exists
 * (E6: interact.cls carries no licence statement — bring-your-own only).
 */

export type TeXEngine = "pdflatex" | "xelatex";
export type BibBackend = "natbib-numeric" | "natbib-authoryear" | "class-native" | "inline-text";
export type FrontMatterMacros = "generic" | "acmart" | "elsarticle" | "sn-jnl" | "interact";

export interface TargetManifest {
  id: string;
  name: string;
  publisher: string;
  engine: TeXEngine;
  documentclass: string;
  clsBundled: boolean;
  clsUpstream: { url: string; licence: string; note?: string } | null;
  texLiveRequirement: string;
  packages: string[];
  bibliography: BibBackend;
  bstFile: string | null;
  frontMatterMacros: FrontMatterMacros;
  notes: string[];
}

export const TARGETS: Record<string, TargetManifest> = {
  "generic-article": {
    id: "generic-article",
    name: "Generic article (journal-agnostic)",
    publisher: "OmniTeX",
    engine: "pdflatex",
    documentclass: "\\documentclass[11pt,a4paper]{article}",
    clsBundled: true,
    clsUpstream: null,
    texLiveRequirement: "any",
    packages: [
      "geometry", "amsmath", "amssymb", "amsfonts", "bm", "graphicx",
      "booktabs", "xltabular", "multirow", "array", "caption", "hyperref",
    ],
    bibliography: "natbib-numeric",
    bstFile: "plainnat",
    frontMatterMacros: "generic",
    notes: [
      "Default target: compiles with any TeX Live from the last decade.",
      "Use this when the journal has no class file of its own.",
    ],
  },
  acmart: {
    id: "acmart",
    name: "ACM (acmart)",
    publisher: "ACM",
    engine: "xelatex",
    documentclass: "\\documentclass[sigconf,review]{acmart}",
    clsBundled: true, // LPPL 1.3c — redistribution permitted with notices
    clsUpstream: {
      url: "https://ctan.org/pkg/acmart",
      licence: "LPPL 1.3c",
      note: "Bundled class files carry their own licence headers; THIRD_PARTY_NOTICES.md lists versions.",
    },
    texLiveRequirement: "2022+",
    packages: [],
    bibliography: "class-native",
    bstFile: "ACM-Reference-Format",
    frontMatterMacros: "acmart",
    notes: [
      "acmart REQUIRES XeLaTeX for CJK/complex scripts and defaults to it here (E2/E9).",
      "review + anonymous options belong to the authors to set at submission time.",
    ],
  },
  elsarticle: {
    id: "elsarticle",
    name: "Elsevier (elsarticle)",
    publisher: "Elsevier",
    engine: "pdflatex",
    documentclass: "\\documentclass[preprint,12pt]{elsarticle}",
    clsBundled: true, // LPPL 1.3 (CTAN 3.4) — redistribution permitted with notices
    clsUpstream: {
      url: "https://ctan.org/pkg/elsarticle",
      licence: "LPPL 1.3",
      note: "E8: manual 3.4c; \\corref/\\cortext, \\ead, \\affiliation[...]{organization,...} macros are emitted.",
    },
    texLiveRequirement: "any",
    packages: [],
    bibliography: "natbib-numeric",
    bstFile: "elsarticle-num",
    frontMatterMacros: "elsarticle",
    notes: [
      "Elsevier's separate CAS templates are a different family — not covered in v0.1.",
    ],
  },
  "sn-jnl": {
    id: "sn-jnl",
    name: "Springer Nature (sn-jnl)",
    publisher: "Springer Nature",
    engine: "pdflatex",
    documentclass: "\\documentclass[sn-basic,pdflatex]{sn-jnl}",
    clsBundled: false, // header declares LPPL 1.3c but the class ships with the template zip — bring-your-own (E7)
    clsUpstream: {
      url: "https://www.springernature.com/gp/authors/campaigns/latex-author-support",
      licence: "LPPL 1.3c (per class header; confirm in the official zip)",
      note: "Bring-your-own: import sn-jnl.cls and the sn-*.bst you received with the journal template. Hash-checked at import.",
    },
    texLiveRequirement: "2018", // Editorial Manager compiles with TeX Live 2018 (E7)
    packages: [],
    bibliography: "class-native",
    bstFile: "sn-basic", // shipped with the class; reference styles: sn-basic, sn-mathphys-num/-ay, sn-aps, sn-vancouver-num/-ay, sn-apa, sn-chicago, sn-nature
    frontMatterMacros: "sn-jnl",
    notes: [
      "eJP needs the pdflatex option (E7); it is fixed in the document class line.",
      "Only TeX Live 2018-era packages are requested in the preamble.",
    ],
  },
  interact: {
    id: "interact",
    name: "Taylor & Francis (interact)",
    publisher: "Taylor & Francis",
    engine: "pdflatex",
    documentclass: "\\documentclass[]{interact}",
    clsBundled: false, // E6: interact.cls v1.05 carries no licence statement — NOT bundled
    clsUpstream: {
      url: "https://www.tandf.co.uk//journals/authors/style/layout.asp",
      licence: "no licence statement found in the class header (E6)",
      note: "Bring-your-own template import with hash check; a permission request to T&F is tracked in docs/plan/phase-2.md.",
    },
    texLiveRequirement: "any",
    packages: [],
    bibliography: "class-native",
    bstFile: "interactapasort",
    frontMatterMacros: "interact",
    notes: [
      "You must supply interact.cls (and interactapasort.bst if using the APA style) from the journal's author pack.",
      "OmniTeX still renders a compilable generic-article preview when the class is missing.",
    ],
  },
};

export const TARGET_IDS = Object.keys(TARGETS);

export function getTarget(id: string): TargetManifest | null {
  return TARGETS[id] ?? null;
}
