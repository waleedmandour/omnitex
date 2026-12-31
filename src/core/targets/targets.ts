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
  /** Template family version the manifest was verified against (official
   *  sample/CTAN), and the ISO date of that verification (Phase 3 item 20). */
  verifiedVersion?: string;
  verifiedAt?: string;
  /** True when the document class emits \\bibliographystyle itself from the
   *  chosen reference-style option — the renderer must not emit a second one
   *  (Phase 3 item 18, verified against sn-jnl template v3). */
  classSetsBibliographystyle?: boolean;
  /** Options for the natbib load (Phase 3 item 19: interact needs
   *  [longnamesfirst,sort] per the official APA sample). */
  natbibOptions?: string;
  /** A \\bibpunct line emitted after natbib (interact APA sample). */
  natbibBibpunct?: string;
  /** User-template preamble lines kept verbatim (Phase 4 item 25). When set,
   *  the static package list is skipped and dynamic packages are added only
   *  when the sample preamble does not already load them. */
  customPreamble?: string[];
  /** Stored template id behind this manifest (Phase 4 item 27). */
  templateId?: string;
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
    documentclass: "\\documentclass[manuscript,screen,review]{acmart}",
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
    authorNotes: [
      "Add CCS concepts (\\ccsdesc) and a \\keywords{} list — OmniTeX never invents classification data.",
      "Anonymous review: add the 'anonymous' option yourself at submission time.",
    ],
    verifiedVersion: "2.22 (2026-11-24)",
    verifiedAt: "2026-12-31",
    notes: [
      "acmart REQUIRES XeLaTeX for CJK/complex scripts and defaults to it here (E2/E9).",
      "Verified against acmart v2.22: default format is 'manuscript'; the official submission sample passes [manuscript,screen,review]; \\country is a hard error when missing, \\institution/\\city warn.",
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
    verifiedVersion: "3.5 (2026-01-09)",
    verifiedAt: "2026-12-31",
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
    bstFile: "sn-basic", // shipped with the class; reference styles: sn-basic, sn-mathphys-num/-ay, sn-aps, sn-vancouver, sn-apacite, sn-chicago, sn-nature
    frontMatterMacros: "sn-jnl",
    classSetsBibliographystyle: true,
    verifiedVersion: "3 (December 2023)",
    verifiedAt: "2026-12-31",
    notes: [
      "eJP needs the pdflatex option (E7); it is fixed in the document class line.",
      "Verified against sn-jnl template v3 (December 2023): the CLASS sets \\bibliographystyle from the reference-style option — OmniTeX must not emit one. The APA bst is sn-apacite.bst ('sn-apa' is only the class option). Author macros: \\author*{\\fnm{}\\sur{}} + \\email; affiliations \\affil[n]{\\orgname{}, \\orgaddress{\\city{}, …}}; only the corresponding author is starred.",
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
    bibliography: "natbib-authoryear",
    bstFile: "apacite",
    frontMatterMacros: "interact",
    natbibOptions: "longnamesfirst,sort",
    natbibBibpunct: "\\bibpunct[, ]{(}{)}{;}{a}{,}{,}",
    verifiedVersion: "1.05 (2017-07-31)",
    verifiedAt: "2026-12-31",
    notes: [
      "You must supply interact.cls (v1.05 is the current T&F version; not on CTAN) and apacite.bst from the journal's author pack.",
      "Verified against the official interactapasample v1.05: keywords live in a 'keywords' ENVIRONMENT (never \\PACS), the class does NOT load natbib — the sample loads [longnamesfirst,sort]{natbib} + \\bibpunct; the current reference style is apacite (the old interactapasort.bst no longer ships).",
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
    bstFile: "sn-apacite",
    frontMatterMacros: "sn-jnl",
    classSetsBibliographystyle: true,
    verifiedVersion: "3 (December 2023)",
    verifiedAt: "2026-12-31",
    notes: [
      "LRE (journal 10579) publishes APA author–year references (verified against the journal's typeset output). The sn-apa CLASS OPTION maps to sn-apacite.bst + apacite — there is no sn-apa.bst in the template.",
      "Bring-your-own class like sn-jnl; a compilable generic-article preview is emitted until sn-jnl.cls is supplied.",
      "Linguistic examples (numbered glosses) are body content — use the standard enumitem/quote workflow; no class-specific macros are emitted.",
    ],
  },
  softwarex: {
    id: "softwarex",
    name: "SoftwareX (Elsevier, elsarticle)",
    publisher: "Elsevier",
    engine: "pdflatex",
    documentclass: "\\documentclass[preprint,12pt,a4paper]{elsarticle}",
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
      "Word limit: 4000 words excluding title, authors, affiliations, references and metadata tables (including abstract, running text, captions, footnotes).",
    ],
    bibliography: "natbib-numeric",
    bstFile: "elsarticle-num",
    frontMatterMacros: "elsarticle",
    verifiedVersion: "SoftwareX article template (elsarticle-based)",
    verifiedAt: "2026-12-31",
    notes: [
      "Verified against published SoftwareX papers (arXiv sources of the official template): the class line is [preprint,12pt,a4paper]{elsarticle} and the reference style is NUMBERED (\\bibliographystyle{elsarticle-num}), not author-year — the guide's indexed text says 'Indicate references by number(s) in square brackets'.",
      "The SoftwareX-specific 'Current code version' metadata block is emitted as a clearly marked comment block — complete it from the journal's author pack before submission; OmniTeX never invents metadata.",
      "Keywords use elsarticle's \\begin{keyword} environment with \\sep separators (emitted by the elsarticle front-matter style).",
    ],
  },
};

export const TARGET_IDS = Object.keys(TARGETS);

export function getTarget(id: string): TargetManifest | null {
  return TARGETS[id] ?? null;
}
