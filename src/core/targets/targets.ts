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
  /** Packages the document class already loads itself — the renderer must
   *  not \usepackage them again (re-loading amssymb after acmart's newtxmath
   *  is a hard error: "\Bbbk already defined"). */
  providesPackages?: string[];
  /** Two-column class layout: longtable (xltabular) cannot span columns, so
   *  tables fall back to plain tabular floats. */
  twoColumn?: boolean;
  /** Extra lines emitted right after \documentclass (e.g. \journal{SoftwareX}). */
  classExtras?: string[];
  /** Author-action notes emitted as LaTeX comments at the top of main.tex —
   *  journal requirements OmniTeX deliberately does not guess at. */
  authorNotes?: string[];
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
    // acmart loads amsmath/amsthm and its symbol stack (newtxmath covers the
    // AMS symbols). Re-loading amssymb on top is a compile error, verified
    // with tectonic 0.15 on the generated project.
    providesPackages: ["amsmath", "amssymb", "amsfonts", "natbib", "hyperref", "graphicx"],
    twoColumn: true, // sigconf is two-column; longtable is unusable there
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
  lre: {
    id: "lre",
    name: "Language Resources and Evaluation (Springer, sn-jnl)",
    publisher: "Springer Nature",
    engine: "pdflatex",
    documentclass: "\\documentclass[sn-apa,pdflatex]{sn-jnl}",
    clsBundled: false, // same sn-jnl class — ships with the journal template zip (E7)
    clsUpstream: {
      url: "https://www.springernature.com/gp/authors/campaigns/latex-author-support",
      licence: "LPPL 1.3c (per class header; confirm in the official zip)",
      note: "Bring-your-own: import sn-jnl.cls and sn-apa.bst from the Springer Nature template. Hash-checked at import.",
    },
    texLiveRequirement: "2018",
    packages: [],
    bibliography: "class-native",
    bstFile: "sn-apa",
    frontMatterMacros: "sn-jnl",
    notes: [
      "LRE submission guidelines recommend Springer Nature's LaTeX template with APA 7 author–year references — hence the sn-apa reference style (journal 10579).",
      "Bring-your-own class like sn-jnl; a compilable generic-article preview is emitted until sn-jnl.cls is supplied.",
      "Linguistic examples (numbered glosses) are body content — use the standard enumitem/quote workflow; no class-specific macros are emitted.",
    ],
  },
  softwarex: {
    id: "softwarex",
    name: "SoftwareX (Elsevier, elsarticle)",
    publisher: "Elsevier",
    engine: "pdflatex",
    documentclass: "\\documentclass[authoryear,preprint,review,12pt]{elsarticle}",
    clsBundled: true, // LPPL 1.3 — SoftwareX uses the standard elsarticle.cls per Elsevier's LaTeX instructions
    clsUpstream: {
      url: "https://ctan.org/pkg/elsarticle",
      licence: "LPPL 1.3",
      note: "SoftwareX is an elsarticle journal (author-year option); \\journal{SoftwareX} is emitted after the class line.",
    },
    texLiveRequirement: "any",
    packages: [],
    classExtras: ["\\journal{SoftwareX}"],
    authorNotes: [
      "SoftwareX publishes a structured 'Current code version' metadata block (current code version, permanent link, legal code license, code compute environment, etc.) — complete the journal's own template block before submission; OmniTeX never invents metadata.",
      "Declare the software's current version and repository in the author pack's required fields per the SoftwareX guide for authors.",
    ],
    bibliography: "natbib-authoryear",
    bstFile: "elsarticle-harv",
    frontMatterMacros: "elsarticle",
    notes: [
      "Elsevier's LaTeX instructions state SoftwareX uses elsarticle.cls (authoryear, preprint, review, 12pt) — verified against the journal's template.",
      "The SoftwareX-specific 'Current code version' metadata block is emitted as a clearly marked comment block — complete it from the journal's author pack before submission; OmniTeX never invents metadata.",
      "Keywords use elsarticle's \\begin{keyword} environment with \\sep separators (emitted by the elsarticle front-matter style).",
    ],
  },
};

export const TARGET_IDS = Object.keys(TARGETS);

export function getTarget(id: string): TargetManifest | null {
  return TARGETS[id] ?? null;
}
