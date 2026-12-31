/**
 * LaTeX renderer (R8.8): Manuscript IR → main.tex for a target manifest.
 * Deterministic output (P6): fixed section labels, sorted citation key lists,
 * no wall-clock content. Escape layer per engine (Appendix C substitute).
 */

import type { Manuscript, ParagraphBlock, Run, BodyItem, HeadingBlock, TableBlock } from "../model/ir.js";
import type { TargetManifest } from "../targets/targets.js";
import { escapeTex, textToTex, wrapLatex } from "./escape.js";
import { renderTable } from "../tables/tables.js";
import { extentToWidthFraction } from "../images/images.js";
import type { Ledger } from "../model/ir.js";

export interface RenderContext {
  ledger: Ledger;
  /** bookmark name → target classification from the parser. */
  bookmarks: Map<string, { kind: "fig" | "tab" | "eq" | "other"; paraIndex: number }>;
  /** figure output extension after processing (png/jpg). */
  figureExt: (figureId: string) => string;
  /** Resolve a bookmark to a LaTeX label it actually points at, or null. */
  refLabel: (bookmark: string) => string | null;
}

export interface RenderResult {
  mainTex: string;
  usedPackages: string[];
  warnings: string[];
  bibliographyCommand: boolean;
  /** Non-null when the content forced a different engine (Phase 2 item 13:
   *  Arabic script is fatal in pdfLaTeX — the project switches to XeLaTeX). */
  engineOverride: "xelatex" | null;
}

const SECTION_CMDS = ["section", "subsection", "subsubsection", "paragraph", "subparagraph", "subparagraph"] as const;

export function renderManuscript(
  ms: Manuscript,
  target: TargetManifest,
  ctx: RenderContext,
): RenderResult {
  const warnings: string[] = [];
  const usedPackages = new Set<string>(target.packages);
  const engine = target.engine;
  const body = ms.body;

  // para index → figure output name (for cross-refs and figure blocks)
  const paraFigure = new Map<number, string>();
  for (const item of body) {
    if (item.kind !== "para") continue;
    for (const run of item.runs) {
      if (run.kind === "image") {
        const fig = ms.figures.find((f) => f.figureId === run.figureId);
        if (fig?.outputName) paraFigure.set(item.paraIndex, fig.outputName);
      }
    }
  }

  // bookmark → section label (Phase 2 item 13: the label derives from the
  // heading TEXT so emitHeading can emit the matching \label)
  const headingByPara = new Map<number, HeadingBlock>();
  for (const item of body) if (item.kind === "heading") headingByPara.set(item.paraIndex, item);
  const bookmarkLabel = new Map<string, string>();
  for (const [name, info] of ctx.bookmarks) {
    const h = headingByPara.get(info.paraIndex);
    if (h) bookmarkLabel.set(name, `sec:${sanitizeLabel(h.text)}`);
  }

  // bookmark → LaTeX label resolver (R8.3.7): figures, tables, then sections
  const ctx2: RenderContext = {
    ...ctx,
    refLabel: (bookmark: string): string | null => {
      const info = ctx.bookmarks.get(bookmark);
      if (!info) return null;
      const fig = paraFigure.get(info.paraIndex);
      if (info.kind === "fig" && fig) return `fig:${fig}`;
      if (info.kind === "tab") {
        const tbl = body.find(
          (b, idx) =>
            b.kind === "table" &&
            findCaptionBefore(body, idx, "tab")?.paraIndex === info.paraIndex,
        );
        if (tbl && tbl.kind === "table") return `tab:table-${String(tbl.tableIndex).padStart(3, "0")}`;
      }
      return bookmarkLabel.get(bookmark) ?? null;
    },
  };
  void bookmarkLabel;

  const out: string[] = [];
  // Phase 2 item 13: Arabic script in a pdflatex target is fatal — switch the
  // project to XeLaTeX with fontspec + an Arabic-capable font. The bidi
  // package is loaded only for genuinely RTL-marked paragraphs: bidi
  // redefines \@tabular and breaks tabular/xltabular when there is nothing
  // RTL to lay out (Phase 5 item 31 stress-compile finding).
  const arabic = hasArabicText(ms);
  const rtlParagraphs = ms.body.some((b) => b.kind === "para" && b.bidi);
  const engineOverride: "xelatex" | null = arabic && engine === "pdflatex" ? "xelatex" : null;
  emitPreamble(out, target, ms, usedPackages, arabic, rtlParagraphs && engineOverride !== null);
  if (rtlParagraphs && arabic) {
    warnings.push("RTL paragraphs present: bidi redefines tabular — verify table layout in the PDF.");
  }
  out.push("\\begin{document}");
  emitFrontMatter(out, ms, target, engine);

  let i = 0;
  while (i < body.length) {
    const item = body[i]!;
    if (item.kind === "heading") {
      emitHeading(out, item, ctx2, bookmarkLabel);
      i++;
      continue;
    }
    if (item.kind === "table") {
      // caption comes from the paragraph before the table, if any (R8.7.2)
      const capPara = findCaptionBefore(body, i, "tab");
      emitTable(out, item, ms, target, ctx2, capPara, usedPackages, warnings);
      i++;
      continue;
    }
    // paragraph-level constructs
    const p = item;
    if (p.runs.length > 0 && p.runs.every((r) => r.kind === "math" && r.display)) {
      emitDisplayMath(out, p);
      i++;
      continue;
    }
    if (p.runs.length > 0 && p.runs.some((r) => r.kind === "image")) {
      emitFigureBlock(out, p, ms, target, ctx2);
      i++;
      continue;
    }
    // lists: consecutive paragraphs sharing numId (R8.3.9)
    if (p.numId !== null) {
      const group: ParagraphBlock[] = [];
      while (i < body.length) {
        const b = body[i]!;
        if (b.kind !== "para" || b.numId !== p.numId) break;
        group.push(b);
        i++;
      }
      emitList(out, group, ctx2, ms);
      continue;
    }
    // caption paragraph right after a figure block was consumed there — skip here
    emitParagraph(out, p, ctx2, ms, engine, engineOverride !== null);
    i++;
  }

  // references section (R8.4.9)
  const hasResolvable = ms.occurrences.some((o) => o.itemIds.length > 0);
  if (hasResolvable) {
    for (const item of ms.items) {
      if (item.uncited) {
        out.push(`\\nocite{${item.key}}`);
        ctx.ledger.add({
          kind: "note",
          area: "citation",
          reasonCode: "CITATION-UNCITED",
          message: `${item.key} appears in the source bibliography but is never cited — added to \\nocite.`,
          location: { nearestHeading: null, paraIndex: null },
          confidence: null,
          origin: "rule",
        });
      }
    }
    // sn-jnl (template v3) sets \\bibliographystyle from the class option —
    // emitting a second one is an error (Phase 3 item 18)
    if (target.bstFile && target.bibliography !== "inline-text" && !target.classSetsBibliographystyle) {
      out.push(`\\bibliographystyle{${target.bstFile}}`);
    }
    out.push("\\bibliography{refs}");
  } else if (ms.keptBibliographyText) {
    out.push("\\section*{References}");
    for (const t of ms.keptBibliographyText) {
      out.push(wrapLatex(`\\noindent ${textToTex(t, engine)}`));
      out.push("");
    }
  }
  void engine;

  out.push("\\end{document}");
  return {
    mainTex: out.join("\n").replace(/\n{3,}/g, "\n\n"),
    usedPackages: [...usedPackages],
    warnings,
    bibliographyCommand: hasResolvable,
    engineOverride,
  };
}

/* ---------------------------------------------------------------- preamble -- */

function emitPreamble(out: string[], target: TargetManifest, ms: Manuscript, usedPackages: Set<string>, arabic = false, rtlParagraphs = false): void {
  out.push("% Generated by OmniTeX v0.1.0 — regenerate, do not hand-edit blindly.");
  out.push(target.documentclass);
  for (const extra of target.classExtras ?? []) out.push(extra);
  if (target.authorNotes?.length) {
    out.push("% ---- Author actions required before submission ----");
    for (const note of target.authorNotes) out.push(`% ${note}`);
    out.push("% ----------------------------------------------------");
  }
  out.push("");
  // Packages the document class already provides are dropped from both the
  // static set and the dynamic set — re-loading them is at best a warning and
  // at worst a hard error (amssymb after acmart's newtxmath: "\Bbbk already
  // defined").
  const provides = new Set(target.providesPackages ?? []);
  // user-template preamble kept verbatim: dynamic packages are added only if
  // the sample does not already load them (Phase 4 item 25)
  const samplePackages = new Set<string>((target.customPreamble ?? [])
    .map((l) => l.match(/\\usepackage(?:\[[^\]]*\])?\{([^}]+)\}/)?.[1] ?? "")
    .flatMap((names) => (names ? names.split(",").map((n) => n.trim()) : [])));
  const dynamic = new Set<string>();
  if (ms.figures.some((f) => !f.placeholder)) dynamic.add("graphicx");
  if (ms.body.some((b) => b.kind === "table")) {
    // The table renderer emits xltabular/tabular with booktabs rules and
    // \multirow for vertical merges (tables.ts) — all three packages are
    // needed whenever any table exists. Targets with empty static package
    // lists (elsarticle, acmart, …) previously compiled without them.
    dynamic.add("booktabs");
    dynamic.add("xltabular");
    dynamic.add("multirow");
    dynamic.add("array");
  }
  const needsMath = JSON.stringify(ms.body).includes('"math"');
  if (needsMath) {
    dynamic.add("amsmath");
    dynamic.add("amssymb");
    dynamic.add("bm");
  }
  // strikethrough runs use \sout (ulem); [normalem] keeps \emph as italics
  if (bodyHasStrike(ms.body)) dynamic.add("ulem");
  // \href/\url need hyperref — link runs in targets with empty static package
  // lists (elsarticle, softwarex, sn-jnl, interact) previously emitted \href
  // with hyperref never loaded (Phase 2 item 10). acmart provides hyperref.
  if (bodyHasLink(ms.body) && !provides.has("hyperref")) dynamic.add("hyperref");
  if (arabic) dynamic.add("fontspec");
  if (target.bibliography === "natbib-numeric" || target.bibliography === "natbib-authoryear") {
    dynamic.add("natbib");
  }
  if (target.frontMatterMacros === "generic") dynamic.add("geometry");
  // one sorted \usepackage per package; hyperref loaded last (standard practice)
  // user-template preamble kept verbatim (Phase 4 item 25): dynamic packages
  // are added only when the sample preamble does not already load them
  if (target.customPreamble) {
    for (const line of target.customPreamble) out.push(line);
  }
  const all = new Set<string>(
    [...(target.customPreamble ? [] : target.packages), ...dynamic].filter((p) => {
      if (provides.has(p)) return false;
      if (target.customPreamble && samplePackages.has(p) && p !== "hyperref") return false;
      return true;
    }),
  );
  const ordered = [...all].filter((p) => p !== "hyperref").sort();
  for (const pkg of ordered) {
    usedPackages.add(pkg);
    if (pkg === "ulem") out.push("\\usepackage[normalem]{ulem}");
    else if (pkg === "natbib" && target.bibliography === "natbib-numeric") {
      // numeric \\citep rendering needs the option (Phase 2 item 13); plainnat
      // defaults to author–year otherwise
      out.push("\\usepackage[numbers]{natbib}");
    } else if (pkg === "natbib" && target.natbibOptions) {
      // interact's official APA sample loads [longnamesfirst,sort]{natbib}
      // (Phase 3 item 19: the class does not load natbib itself)
      out.push(`\\usepackage[${target.natbibOptions}]{natbib}`);
    } else out.push(`\\usepackage{${pkg}}`);
  }
  if (all.has("hyperref")) {
    usedPackages.add("hyperref");
    out.push("\\usepackage{hyperref}");
  }
  if (target.natbibBibpunct) {
    out.push(target.natbibBibpunct);
  }
  if (arabic) {
    // Arabic-capable main font + bidi support; bidi loads after every other
    // package including hyperref (Phase 2 item 13). Font files are addressed
    // by filename — kpathsea finds them in the TeX bundle even when the OS
    // fontconfig does not know the family name.
    out.push("\\setmainfont{Amiri-Regular.ttf}[BoldFont=Amiri-Bold.ttf,ItalicFont=Amiri-Italic.ttf,BoldItalicFont=Amiri-BoldItalic.ttf]");
    if (rtlParagraphs) {
      usedPackages.add("bidi");
      out.push("\\usepackage{bidi}");
    }
  }
  out.push("");
}

/* ------------------------------------------------------------- front matter -- */

function authorName(macroStyle: FrontMatterStyle, literal: string, given: string | null, particle: string | null, family: string | null): string {
  void macroStyle;
  void literal;
  return [given, particle, family].filter(Boolean).join(" ");
}

type FrontMatterStyle = TargetManifest["frontMatterMacros"];

function emitFrontMatter(out: string[], ms: Manuscript, target: TargetManifest, engine: "pdflatex" | "xelatex"): void {
  const fm = ms.frontMatter;
  const esc = (s: string) => textToTex(s, engine);
  const style = target.frontMatterMacros;

  if (style === "elsarticle") {
    out.push("\\begin{frontmatter}");
    if (fm.title) out.push(`\\title{${esc(fm.title)}}`);
    emitAuthorsFor(out, ms, style, engine);
    if (fm.abstract) {
      out.push("\\begin{abstract}");
      out.push(wrapLatex(esc(fm.abstract.replace(/\n/g, " "))));
      out.push("\\end{abstract}");
    }
    if (fm.keywords.length > 0) {
      out.push(`\\begin{keyword}\n  ${fm.keywords.map(esc).join(" \\sep ")}\n\\end{keyword}`);
    }
    out.push("\\end{frontmatter}");
    return;
  }
  if (style === "acmart") {
    if (fm.title) out.push(`\\title{${esc(fm.title)}}`);
    emitAuthorsFor(out, ms, style, engine);
    if (fm.abstract) {
      out.push("\\begin{abstract}");
      out.push(wrapLatex(esc(fm.abstract.replace(/\n/g, " "))));
      out.push("\\end{abstract}");
    }
    if (fm.keywords.length > 0) {
      out.push(`\\keywords{${fm.keywords.map(esc).join(", ")}}`);
    }
    out.push("\\maketitle");
    return;
  }
  if (style === "sn-jnl") {
    if (fm.title) out.push(`\\title{${esc(fm.title)}}`);
    emitAuthorsFor(out, ms, style, engine);
    if (fm.abstract) out.push(`\\abstract{${wrapLatex(esc(fm.abstract.replace(/\n/g, " ")))}}`);
    if (fm.keywords.length > 0) out.push(`\\keywords{${fm.keywords.map(esc).join(", ")}}`);
    out.push("\\maketitle");
    return;
  }
  if (style === "interact") {
    if (fm.title) out.push(`\\title{${esc(fm.title)}}`);
    emitAuthorsFor(out, ms, style, engine);
    if (fm.abstract) {
      out.push("\\begin{abstract}");
      out.push(wrapLatex(esc(fm.abstract.replace(/\n/g, " "))));
      out.push("\\end{abstract}");
    }
    // Phase 3 item 19: interact.cls defines a keywords ENVIRONMENT — \PACS
    // (and \keywords{}) are undefined control sequences
    if (fm.keywords.length > 0) {
      out.push("\\begin{keywords}");
      out.push(`  ${fm.keywords.map(esc).join("; ")}`);
      out.push("\\end{keywords}");
    }
    out.push("\\maketitle");
    return;
  }
  // generic-article
  if (fm.title) out.push(`\\title{${esc(fm.title)}}`);
  if (fm.runningTitle) out.push(`\\newcommand{\\omnitexrunningtitle}{${esc(fm.runningTitle)}}`);
  if (fm.authors.length > 0) {
    out.push(`\\author{${fm.authors.map((a) => esc(a.literal)).join(" \\and ")}}`);
  }
  if (fm.affiliations.length > 0) {
    for (const a of fm.affiliations) out.push(`% affiliation: ${esc(a.literal)}`);
  }
  out.push("\\date{}");
  if (fm.title || fm.authors.length > 0) out.push("\\maketitle");
  if (fm.abstract) {
    out.push("\\begin{abstract}");
    out.push(wrapLatex(esc(fm.abstract.replace(/\n/g, " "))));
    out.push("\\end{abstract}");
  }
  if (fm.keywords.length > 0) {
    out.push(`\\noindent\\textbf{Keywords:} ${fm.keywords.map(esc).join(", ")}`);
  }
  void authorName;
}

function emitAuthorsFor(out: string[], ms: Manuscript, style: FrontMatterStyle, engine: "pdflatex" | "xelatex"): void {
  const fm = ms.frontMatter;
  const esc = (s: string) => textToTex(s, engine);
  fm.authors.forEach((a, ai) => {
    const affs = fm.authorAffiliations[ai] ?? [];
    const suffix = affs.length > 0 && affs.every((n) => Number.isInteger(n)) ? affs.map((n) => n + 1).join(",") : "";
    const name = [a.given, a.particle, a.family].filter(Boolean).join(" ") || a.literal;
    if (style === "acmart") {
      out.push(`\\author{${esc(name)}}`);
      // acmart REQUIRES a country on every \affiliation (hard error otherwise,
      // verified with tectonic 0.15). Use the macro form — the key-value form
      // is rejected by the bundled class. When no country was recovered the
      // whole block is omitted (a bare \author compiles); the literal stays
      // as a comment so the information is not lost silently.
      // Phase 3 item 15: keep EVERY linked affiliation (multiple \affiliation
      // blocks per author are allowed); each carries institution+city+country
      // (\\country missing is a hard class error — verified against v2.22).
      const linked = affs.filter((n) => Number.isInteger(n)).map((n) => fm.affiliations[n]!);
      for (const aff of linked) {
        if (!aff?.country && !aff?.organization) continue;
        if (!aff.country) {
          out.push(`% affiliation (acmart requires a country; add one): ${esc(aff.literal)}`);
          continue;
        }
        const inner = [`\\institution{${esc(aff.organization || aff.literal)}}`];
        if (aff.city) inner.push(`\\city{${esc(aff.city)}}`);
        if (aff.state) inner.push(`\\state{${esc(aff.state)}}`);
        inner.push(`\\country{${esc(aff.country)}}`);
        out.push(`\\affiliation{${inner.join("")}}`);
      }
      if (a.email) out.push(`\\email{${esc(a.email)}}`);
    } else if (style === "elsarticle") {
      // Phase 3 item 16: \ead must follow ITS OWN \author (a trailing \ead
      // block binds every email to the last author), and the corresponding
      // author gets \corref per the elsarticle sample.
      out.push(`\\author[${suffix || "1"}]{${esc(name)}}`);
      if (a.corresponding) out.push(`\\corref{cor${ai + 1}}`);
      if (a.email) out.push(`\\ead{${esc(a.email)}}`);
    } else if (style === "sn-jnl") {
      // Phase 3 item 18: sn-jnl macros are \fnm/\sur/\email; only the
      // corresponding author is starred (\\author*, per template v3)
      const star = a.corresponding ? "*" : "";
      out.push(`\\author${star}[${suffix || "1"}]{\\fnm{${esc(a.given ?? "")}}\\sur{${esc(a.family ?? name)}}}`);
      if (a.email) out.push(`\\email{${esc(a.email)}}`);
    } else {
      out.push(`\\author{${esc(name)}}`);
    }
  });
  if (style === "elsarticle") {
    fm.affiliations.forEach((aff, idx) => {
      const n = idx + 1;
      const parts = [
        aff.organization ? `organization={${esc(aff.organization)}}` : null,
        aff.addressline ? `addressline={${esc(aff.addressline)}}` : null,
        aff.city ? `city={${esc(aff.city)}}` : null,
        aff.postcode ? `postcode={${esc(aff.postcode)}}` : null,
        aff.state ? `state={${esc(aff.state)}}` : null,
        aff.country ? `country={${esc(aff.country)}}` : null,
      ].filter(Boolean);
      const body = parts.length > 0 ? parts.join(",") : `organization={${esc(aff.literal)}}`;
      out.push(`\\affiliation[${n}]{${body}}`);
    });
    for (const a of fm.authors) {
      if (a.corresponding) {
        const ai = fm.authors.indexOf(a);
        out.push(`\\cortext[cor${ai + 1}]{Corresponding author}`);
      }
    }
  } else if (style === "sn-jnl") {
    // Phase 3 item 18 (template v3): \affil[n]{\orgname{}, \orgaddress{\city{},
    // \postcode{}, \country{}}} — \orgaddress takes ONE argument with nested
    // macros, not key=value pairs.
    fm.affiliations.forEach((aff, idx) => {
      const n = idx + 1;
      const addr = [
        aff.city ? `\\city{${esc(aff.city)}}` : null,
        aff.postcode ? `\\postcode{${esc(aff.postcode)}}` : null,
        aff.state ? `\\state{${esc(aff.state)}}` : null,
        aff.country ? `\\country{${esc(aff.country)}}` : null,
      ].filter(Boolean);
      const parts = [
        aff.organization ? `\\orgname{${esc(aff.organization)}}` : null,
        addr.length > 0 ? `\\orgaddress{${addr.join(", ")}}` : null,
      ].filter(Boolean);
      const body = parts.length > 0 ? parts.join(", ") : `\\orgname{${esc(aff.literal)}}`;
      out.push(`\\affil[${n}]{${body}}`);
    });
  }
}

/* -------------------------------------------------------------------- body -- */

function emitHeading(out: string[], h: HeadingBlock, ctx: RenderContext, bookmarkLabel: Map<string, string>): void {
  const cmd = SECTION_CMDS[Math.min(h.level, SECTION_CMDS.length) - 1]!;
  const starred = h.confidence < 0.9 || !h.numbered;
  const text = h.text.trim();
  // Phase 2 item 13: a bookmarked heading emits its \label so REF fields
  // resolve to \\ref{sec:…} instead of printing "??"
  const label = [...bookmarkLabel.values()].find((l) => l === `sec:${sanitizeLabel(text)}`);
  out.push(`\\${cmd}${starred ? "*" : ""}{${textToTex(text, "pdflatex")}}`);
  if (label) out.push(`\\label{${label}}`);
  // review flag for promoted bold-only headings (R8.3.1)
  if (h.boldOnly && h.confidence <= 0.6) {
    ctx.ledger.add({
      kind: "warning",
      area: "structure",
      reasonCode: "HEADING-BOLD-PROMOTED",
      message: `Paragraph promoted to a heading from bold text: "${text.slice(0, 60)}" — verify in the output.`,
      location: { nearestHeading: text.slice(0, 60), paraIndex: h.paraIndex },
      confidence: h.confidence,
      origin: "rule",
    });
  }
}

function emitParagraph(
  out: string[],
  p: ParagraphBlock,
  ctx: RenderContext,
  ms: Manuscript,
  engine: "pdflatex" | "xelatex",
  arabicMode = false,
): void {
  const text = p.runs.map((r) => renderRun(r, ctx, ms, engine)).join("");
  const trimmed = text.trim();
  if (trimmed === "") return;
  // typed numbering: LaTeX renumbers — do not re-emit the typed number (R8.3.1)
  const body = stripTypedNumber(trimmed);
  // RTL paragraphs get the bidi RTL environment when the document switched to
  // XeLaTeX for Arabic (Phase 2 item 13)
  if (arabicMode && p.bidi) {
    out.push("\\begin{RTL}");
    out.push(wrapLatex(body));
    out.push("\\end{RTL}");
    out.push("");
    return;
  }
  out.push(wrapLatex(body));
  out.push("");
}

function stripTypedNumber(s: string): string {
  // Single letters followed by a period are author initials ("A. Smith"),
  // not list numbering — only letter markers closed with a parenthesis
  // ("B) …") or multi-character Roman numerals ("IV.") count as numbering
  // (Phase 1 item 4). Decimal numbering keeps both forms.
  return s.replace(/^\s*(?:\d{1,2}(?:\.\d{1,2}){0,3}[.)、]|[A-Z][)、]|[IVXLCDM]{2,7}[.)、])\s+/u, "");
}

function emitList(out: string[], group: ParagraphBlock[], ctx: RenderContext, ms: Manuscript): void {
  // Phase 2 item 13: Word numbered lists (decimal/roman/letter numbering.xml
  // formats) render as enumerate instead of bullets
  const ordered = group.some((p) => p.listOrdered === true);
  out.push(ordered ? "\\begin{enumerate}" : "\\begin{itemize}");
  for (const p of group) {
    const text = p.runs.map((r) => renderRun(r, ctx, ms, "pdflatex")).join("").trim();
    out.push(`  \\item ${stripTypedNumber(stripListBullet(text))}`);
  }
  out.push(ordered ? "\\end{enumerate}" : "\\end{itemize}");
  out.push("");
}

function stripListBullet(s: string): string {
  return s.replace(/^[-•·▪◦*]\s+/u, "");
}

function emitDisplayMath(out: string[], p: ParagraphBlock): void {
  const latex = p.runs.map((r) => (r.kind === "math" ? r.latex : "")).join("").trim();
  if (latex === "") return;
  out.push("\\begin{equation}");
  out.push(`  ${latex}`);
  out.push("\\end{equation}");
  out.push("");
}

function emitFigureBlock(
  out: string[],
  p: ParagraphBlock,
  ms: Manuscript,
  target: TargetManifest,
  ctx: RenderContext,
): void {
  for (const run of p.runs) {
    if (run.kind === "math" && run.placeholder) {
      out.push(`\\fbox{\\parbox{0.9\\linewidth}{\\centering [[FORMULA — original equation object preserved in originals/]]}}`);
      out.push("");
      continue;
    }
    if (run.kind !== "image") continue;
    const fig = ms.figures.find((f) => f.figureId === run.figureId);
    if (!fig) continue;
    const ext = ctx.figureExt(fig.figureId);
    if (fig.placeholder) {
      out.push("\\begin{figure}[htbp]");
      out.push("  \\fbox{\\parbox{0.8\\linewidth}{\\centering \\vspace{2em} [[FIGURE PLACEHOLDER]] \\vspace{2em} \\\\ \\small " + escapeTex(fig.alt ?? fig.placeholderReason ?? "figure could not be converted") + "}}");
      if (fig.outputName) out.push(`  \\caption{}\\label{fig:${fig.outputName}}`);
      out.push("\\end{figure}");
      out.push("");
      continue;
    }
    if (!fig.outputName) continue;
    const widthFrac = fig.widthEmu ? extentToWidthFraction(fig.widthEmu) : null;
    const opts: string[] = [];
    if (widthFrac) opts.push(`width=${widthFrac}\\linewidth`);
    if (fig.rotation && Math.abs(fig.rotation) > 0.5) opts.push(`angle=${Math.round(fig.rotation)}`);
    const trim = fig.crop;
    if (trim) {
      const t = (v: number) => v.toFixed(3);
      opts.push(`trim={${t(trim.l)} ${t(trim.b)} ${t(trim.r)} ${t(trim.t)}},clip`);
    }
    out.push("\\begin{figure}[htbp]");
    out.push(`  \\includegraphics[${opts.join(",")}]{figures/${fig.outputName}.${ext}}`);
    const captionText = fig.captionText ? stripCaptionPrefix(fig.captionText) : fig.alt;
    void captionAfter;
    out.push(`  \\caption{${captionText ? textToTex(captionText, target.engine) : ""}}\\label{fig:${fig.outputName}}`);
    out.push("\\end{figure}");
    out.push("");
  }
}

function emitTable(
  out: string[],
  table: TableBlock,
  ms: Manuscript,
  target: TargetManifest,
  ctx: RenderContext,
  capPara: ParagraphBlock | null,
  usedPackages: Set<string>,
  warnings: string[],
): void {
  void ms;
  const cellRenderer = (paras: ParagraphBlock[]): string =>
    paras
      .map((p) => p.runs.map((r) => renderRun(r, ctx, ms, target.engine)).join(" ").trim())
      .filter((s) => s !== "")
      .join(" ");
  // Two-column targets cannot host longtable — pass allowLongtable=false so
  // xltabular is suppressed (see TableRenderOptions).
  const rendered = renderTable(
    table,
    { longTableRowsThreshold: 20, textWidthEmu: 5486400, allowLongtable: target.twoColumn !== true },
    cellRenderer,
  );
  for (const w of rendered.warnings) warnings.push(w);
  for (const pkg of rendered.usedPackages) usedPackages.add(pkg);
  const capText = table.captionText ?? (capPara ? stripCaptionPrefix(textOfRunsLocal(capPara)) : null);
  const label = `tab:table-${String(table.tableIndex).padStart(3, "0")}`;
  if (rendered.isLong) {
    // Phase 1 item 6: xltabular is a longtable — it cannot live inside a
    // \\begin{table} float (the float is one page tall, so a 70-row table was
    // cut off). The caption goes inside as the longtable head row.
    const capLine = capText
      ? `\\caption{${textToTex(stripCaptionPrefix(capText), target.engine)}}\\label{${label}}\\\\`
      : null;
    const body = capLine
      ? rendered.latex.replace(/\\toprule/, `${capLine}\n\\toprule`)
      : rendered.latex;
    out.push(
      body
        .split("\n")
        .map((l) => "  " + l)
        .join("\n"),
    );
    out.push("");
    return;
  }
  // two-column classes float across the full page width with table*
  const float = target.twoColumn ? "table*" : "table";
  out.push(`\\begin{${float}}[htbp]`);
  out.push("  \\centering");
  if (capText) {
    out.push(`  \\caption{${textToTex(stripCaptionPrefix(capText), target.engine)}}\\label{${label}}`);
  }
  out.push(
    rendered.latex
      .split("\n")
      .map((l) => "  " + l)
      .join("\n"),
  );
  out.push(`\\end{${float}}`);
  out.push("");
}

/* --------------------------------------------------------------------- runs -- */

function renderRun(run: Run, ctx: RenderContext, ms: Manuscript, engine: "pdflatex" | "xelatex"): string {
  switch (run.kind) {
    case "text": {
      // Compose every character format instead of an if/else chain — a
      // bold+italic run must render both (Phase 1 item 1), and superscript /
      // subscript / underline / small caps / strikethrough are kept.
      const inner = textToTex(run.text, engine);
      if (inner === "") return "";
      let s = inner;
      if (run.italic) s = `\\emph{${s}}`;
      if (run.bold) s = `\\textbf{${s}}`;
      if (run.mono) s = `\\texttt{${s}}`;
      if (run.smallCaps) s = `\\textsc{${s}}`;
      if (run.underline) s = `\\underline{${s}}`;
      if (run.strike) s = `\\sout{${s}}`;
      if (run.sup) s = `\\textsuperscript{${s}}`;
      else if (run.sub) s = `\\textsubscript{${s}}`;
      return s;
    }
    case "math":
      if (run.placeholder) return "";
      return `$${run.latex}$`;
    case "citation": {
      const occ = ms.occurrences[run.occurrenceIndex];
      if (!occ) return "";
      return renderCitation(occ, ms);
    }
    case "footnote-ref": {
      const def = [...ms.footnotes, ...ms.endnotes].find((n) => n.noteId === run.noteId);
      const text = def ? def.runs.map((r) => renderRun(r, ctx, ms, engine)).join("").trim() : "";
      if (text === "") return "";
      return `\\footnote{${text}}`;
    }
    case "image":
      return ""; // handled by emitFigureBlock
    case "link":
      return `\\href{${escapeTex(run.url)}}{${textToTex(run.text, engine)}}`;
    case "cross-ref": {
      // \ref only when the bookmark resolved to a real label (R8.3.7);
      // otherwise the rendered text stays (numbers still match the source).
      const label = ctx.refLabel(run.bookmark);
      if (label) return `\\ref{${label}}`;
      return textToTex(run.rendered, engine);
    }
    default:
      return "";
  }
}

function renderCitation(occ: NonNullable<Parameters<typeof renderCitationImpl>[0]>, ms: Manuscript): string {
  return renderCitationImpl(occ, ms);
}

function renderCitationImpl(
  occ: Manuscript["occurrences"][number],
  ms: Manuscript,
): string {
  const keys = occ.itemIds
    .map((id) => ms.items.find((i) => i.id === id)?.key)
    .filter((k): k is string => !!k)
    .sort();
  if (keys.length === 0) {
    // unresolvable: keep the rendered text (numbers stay correct against the kept list)
    return occ.renderedText;
  }
  const cmd = occ.authorOnly ? "\\citet" : occ.suppressAuthor ? "\\citeyearpar" : "\\citep";
  const pre = occ.prefix ? `[${escapeTex(occ.prefix)}]` : "";
  const post = occ.locator ? `[${escapeTex(occ.locator)}]` : occ.suffix ? `[${escapeTex(occ.suffix)}]` : "";
  // natbib reads ONE optional argument as the postnote — a prefix alone must
  // get an empty second bracket or it prints as a suffix (Phase 2 item 14)
  const opts = pre && post ? `${pre}${post}` : pre ? `${pre}[]` : post;
  return `${cmd}${opts}{${keys.join(",")}}`;
}

/* ------------------------------------------------------------------ helpers -- */

function bodyHasStrike(body: BodyItem[]): boolean {
  for (const b of body) {
    if (b.kind !== "para") continue;
    for (const r of b.runs) {
      if (r.kind === "text" && r.strike) return true;
    }
  }
  return false;
}

function bodyHasLink(body: BodyItem[]): boolean {
  for (const b of body) {
    if (b.kind !== "para") continue;
    for (const r of b.runs) {
      if (r.kind === "link") return true;
    }
  }
  return false;
}

const ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

/** True when Arabic-script text appears anywhere in the manuscript. */
function hasArabicText(ms: Manuscript): boolean {
  for (const b of ms.body) {
    if (b.kind === "heading") {
      if (ARABIC_RE.test(b.text)) return true;
      continue;
    }
    if (b.kind !== "para") continue;
    for (const r of b.runs) {
      if (r.kind === "text" && ARABIC_RE.test(r.text)) return true;
      if (r.kind === "link" && ARABIC_RE.test(r.text)) return true;
    }
  }
  const fm = ms.frontMatter;
  for (const s of [fm.title, fm.abstract, fm.runningTitle, ...fm.keywords]) {
    if (s && ARABIC_RE.test(s)) return true;
  }
  for (const a of fm.authors) if (ARABIC_RE.test(a.literal)) return true;
  for (const a of fm.affiliations) if (ARABIC_RE.test(a.literal)) return true;
  for (const n of [...ms.footnotes, ...ms.endnotes]) {
    for (const r of n.runs) if (r.kind === "text" && ARABIC_RE.test(r.text)) return true;
  }
  return false;
}

function sanitizeLabel(s: string): string {
  return s.replace(/[^\p{L}\p{N}-]+/gu, "-").replace(/^-+|-+$/g, "").toLowerCase().slice(0, 60) || "x";
}

function stripTypedNumberOfPara(p: ParagraphBlock): string {
  void p;
  return "";
}
void stripTypedNumberOfPara;

function findCaptionBefore(body: BodyItem[], tableIdx: number, kind: "tab"): ParagraphBlock | null {
  for (let i = tableIdx - 1; i >= 0 && tableIdx - i <= 2; i--) {
    const b = body[i]!;
    if (b.kind === "heading") return null;
    if (b.kind === "para" && b.caption?.kind === kind) return b;
    if (b.kind === "para" && b.runs.length > 0 && textOfRunsLocal(b).trim() !== "") return null;
  }
  return null;
}

function captionAfter(ms: Manuscript, paraIndex: number): ParagraphBlock | null {
  const idx = ms.body.findIndex((b) => b.kind === "para" && b.paraIndex === paraIndex);
  if (idx === -1) return null;
  const next = ms.body[idx + 1];
  if (next && next.kind === "para" && next.caption?.kind === "fig") return next;
  return null;
}

function textOfRunsLocal(p: ParagraphBlock): string {
  return p.runs
    .map((r) => (r.kind === "text" ? r.text : r.kind === "link" ? r.text : ""))
    .join("");
}

function stripCaptionPrefix(t: string): string {
  return t.trim().replace(/^(?:figure|fig\.?|table|tab\.?|scheme|chart|图|表|شكل|جدول)\s*[\d.]*\s*[:.]?\s*/i, "");
}
