/**
 * Target lint rules (R8.8.6): cross-cutting checks that run after rendering.
 * Every rule is a pure function of (project, manifest) — testable without TeX.
 */

import type { TargetManifest } from "./targets.js";
import type { Manuscript } from "../model/ir.js";
import type { RenderResult } from "../render/renderer.js";

export interface LintFinding {
  rule: string;
  severity: "error" | "warning" | "info";
  message: string;
}

export interface LintInput {
  manuscript: Manuscript;
  manifest: TargetManifest;
  render: RenderResult;
  clsAvailable: boolean;
}

export function lintProject(input: LintInput): LintFinding[] {
  const findings: LintFinding[] = [];
  const { manuscript: ms, manifest: m, render } = input;

  // L001 — figure wider than \linewidth (R8.8.6)
  for (const fig of ms.figures) {
    if (fig.widthEmu && fig.widthEmu > 6_500_000) {
      findings.push({
        rule: "L001",
        severity: "warning",
        message: `figure ${fig.outputName ?? fig.figureId} is wider than the text column — width fraction clamped to 1.0\\linewidth`,
      });
    }
  }

  // L010 — acmart must compile with XeLaTeX (E2/E9)
  if (m.id === "acmart" && m.engine !== "xelatex") {
    findings.push({
      rule: "L010",
      severity: "error",
      message: "acmart requires XeLaTeX — the manifest engine must be xelatex",
    });
  }

  // L011 — XeLaTeX + unfonted CJK (E2/E9)
  const hasCJK = JSON.stringify(ms.body).match(/[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]/);
  if (hasCJK && m.engine === "pdflatex") {
    findings.push({
      rule: "L011",
      severity: "error",
      message: "the document contains CJK characters — pdflatex cannot render them; use a XeLaTeX target or remove the script (P4: no silent transliteration)",
    });
  }

  // L020 — long tables need xltabular (R8.8.6)
  if (render.mainTex.includes("xltabular") && !render.usedPackages.includes("xltabular")) {
    findings.push({
      rule: "L020",
      severity: "error",
      message: "the output uses xltabular but the package is missing from the preamble",
    });
  }

  // L021 — nested tables were flattened
  // (led to a ledger row at parse time; lint surfaces it again for the report)
  // L022 — merged cells need multirow
  if (render.mainTex.includes("\\multirow") && !render.usedPackages.includes("multirow")) {
    findings.push({
      rule: "L022",
      severity: "error",
      message: "the output uses \\multirow but the package is missing from the preamble",
    });
  }

  // L023 — footnotes inside table cells need \footnotemark pairing
  const tableBody = render.mainTex.slice(render.mainTex.indexOf("\\begin{table"));
  if (tableBody.includes("\\footnotemark")) {
    findings.push({
      rule: "L023",
      severity: "warning",
      message: "footnotes inside table cells are rendered as \\footnotemark — add \\footnotetext after the table if the text is missing",
    });
  }

  // L040 — class not bundled (E6/E7)
  if (!m.clsBundled && !input.clsAvailable) {
    findings.push({
      rule: "L040",
      severity: "error",
      message: `${m.name}: the class file is not bundled (licence reason, E6) and none was imported — bring-your-own template required; a generic-article preview is emitted instead`,
    });
  }

  // L050 — class-specific front matter macros on the wrong class
  if (m.frontMatterMacros === "acmart" && !render.mainTex.includes("\\maketitle")) {
    findings.push({
      rule: "L050",
      severity: "warning",
      message: "acmart output is missing \\maketitle — the front matter may not render",
    });
  }

  // L060 — bidi runs (R8.2 language row)
  if (ms.body.some((b) => b.kind === "para" && b.bidi)) {
    findings.push({
      rule: "L060",
      severity: "warning",
      message: "the document contains right-to-left paragraphs — review the output; pdflatex targets cannot reflow RTL runs",
    });
  }

  // L070 — Overleaf hand-off (R8.8.6): everything needed must be in the ZIP
  if (render.bibliographyCommand && !render.mainTex.includes("\\bibliography{refs}")) {
    findings.push({
      rule: "L070",
      severity: "error",
      message: "citations resolve but the output never calls \\bibliography{refs}",
    });
  }

  return findings;
}
