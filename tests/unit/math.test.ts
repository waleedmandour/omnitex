import { describe, it, expect } from "vitest";
import { parseXml } from "../../src/core/ooxml/xml-parser.js";
import { ommlToLatex } from "../../src/core/math/omml2latex.js";
import { OMML } from "../helpers/docx-builder.js";
import { convertMathText } from "../../src/core/math/unicode-math.js";

function omml(inner: string): string {
  return `<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">${inner}</m:oMath>`;
}

describe("OMML → LaTeX (R8.5.1)", () => {
  const conv = (xml: string) => ommlToLatex(parseXml(xml)).latex.replace(/\s+/g, " ").trim();

  it("converts runs and plain text", () => {
    expect(conv(omml(`<m:r><m:t>x</m:t></m:r>`))).toBe("x");
  });

  it("converts fractions (bar type)", () => {
    expect(conv(omml(OMML.fraction))).toBe("\\frac{a}{b}");
  });

  it("converts superscript/subscript", () => {
    expect(conv(omml(OMML.sup))).toBe("{x}^{2}");
    expect(conv(omml(OMML.sub))).toBe("{x}_{i}");
  });

  it("converts radicals with degHide", () => {
    expect(conv(omml(OMML.sqrt))).toBe("\\sqrt{x}");
  });

  it("converts n-ary operators with scripts", () => {
    expect(conv(omml(OMML.sumNary))).toBe("\\sum_{i}^{n} {x}");
    expect(conv(omml(OMML.integral))).toBe("\\int_{a}^{b} {f}");
  });

  it("converts matrices", () => {
    expect(conv(omml(OMML.matrix))).toContain("\\begin{matrix}");
    expect(conv(omml(OMML.matrix))).toContain("a & b \\\\");
    expect(conv(omml(OMML.matrix))).toContain("\\end{matrix}");
  });

  it("maps double-struck ℝ (amssymb)", () => {
    expect(conv(omml(OMML.bbR))).toBe("\\mathbb{R}");
  });

  it("maps bold style runs to \\mathbf", () => {
    expect(conv(omml(OMML.boldX))).toBe("\\mathbf{x}");
  });

  it("handles delimiters with custom chars", () => {
    expect(conv(omml(`<m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val="}"/></m:dPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:d>`))).toBe(
      "\\left\\{x\\right\\}",
    );
  });

  it("handles accents", () => {
    expect(conv(omml(`<m:acc><m:accPr><m:chr m:val="̂"/></m:accPr><m:e><m:r><m:t>x</m:t></m:r></m:e></m:acc>`))).toBe("\\hat{x}");
  });

  it("handles limLow (underset)", () => {
    expect(conv(omml(`<m:limLow><m:e><m:r><m:t>max</m:t></m:r></m:e><m:lim><m:r><m:t>x</m:t></m:r></m:lim></m:limLow>`))).toBe(
      "\\underset{x}{max}",
    );
  });

  it("emits a placeholder for unknown constructs (never invented math, R8.5.4)", () => {
    const res = ommlToLatex(parseXml(omml(`<m:mystery><m:r><m:t>x</m:t></m:r></m:mystery>`)));
    expect(res.latex).toContain("FORMULA");
    expect(res.diagnostics.length).toBeGreaterThan(0);
  });

  it("converts Greek and operators", () => {
    expect(convertMathText("α+∞").latex).toBe("\\alpha+\\infty");
    expect(convertMathText("𝕀").latex).toBe("\\mathbb{I}");
    expect(convertMathText("𝛕").latex).toContain("\\tau");
    // invisible function-apply chars are stripped
    expect(convertMathText("sin\u2061x").latex).toBe("sinx");
  });

  it("normal-text runs become \\text", () => {
    expect(conv(omml(`<m:r><m:rPr><m:nor m:val="on"/></m:rPr><m:t>where</m:t></m:r>`))).toBe("\\text{where}");
  });
});

describe("OMML double-escaping and eqArr alignment (Phase 2 item 12)", () => {
  const conv = (xml: string) => ommlToLatex(parseXml(xml)).latex.replace(/\s+/g, " ").trim();

  it("limLow with an arrow limit does not double-escape (no \\text{\\textbackslash})", () => {
    const tex = conv(omml(
      `<m:limLow><m:e><m:r><m:t>f</m:t></m:r></m:e><m:lim><m:r><m:t>n→∞</m:t></m:r></m:lim></m:limLow>`,
    ));
    expect(tex).toBe("\\underset{n\\rightarrow\\infty}{f}");
    expect(tex).not.toContain("textbackslash");
  });

  it("groupChr operator from convertMathText is not escaped twice", () => {
    // chr "→" (U+2192) → \rightarrow; previously escapeMathAtom ran over the
    // already-escaped output and produced \text{\textbackslash}rightarrow
    const tex = conv(omml(
      `<m:groupChr><m:groupChrPr><m:chr m:val="→"/></m:groupChrPr><m:e><m:r><m:t>x</m:t></m:r></m:e><m:lim><m:r><m:t>max</m:t></m:r></m:lim></m:groupChr>`,
    ));
    expect(tex).toBe("\\overset{\\rightarrow}{x}");
    expect(tex).not.toContain("textbackslash");
  });

  it("nary operator not in BIG_OPERATORS is not escaped twice", () => {
    const tex = conv(omml(
      `<m:nary><m:naryPr><m:chr m:val="⊕"/></m:naryPr><m:sub><m:r><m:t>i</m:t></m:r></m:sub><m:e><m:r><m:t>x</m:t></m:r></m:e></m:nary>`,
    ));
    expect(tex).toBe("\\oplus_{i} {x}");
    expect(tex).not.toContain("textbackslash");
  });

  it("unknown function names are not escaped twice", () => {
    const tex = conv(omml(
      `<m:func><m:fName><m:r><m:t>sgn</m:t></m:r></m:fName><m:e><m:r><m:t>x</m:t></m:r></m:e></m:func>`,
    ));
    expect(tex).toBe("\\mathrm{sgn}{x}");
    expect(tex).not.toContain("textbackslash");
  });

  it("eqArr rows with & markers use aligned, keeping the alignment", () => {
    const tex = conv(omml(
      `<m:eqArr><m:e><m:r><m:t>a &amp;= b</m:t></m:r></m:e><m:e><m:r><m:t>c &amp;= d</m:t></m:r></m:e></m:eqArr>`,
    ));
    expect(tex).toContain("\\begin{aligned}");
    expect(tex).toContain("a &= b");
    expect(tex).toContain("c &= d");
    expect(tex).toContain("\\end{aligned}");
    expect(tex).not.toContain("\\&");
  });

  it("eqArr rows without markers stay gathered", () => {
    const tex = conv(omml(
      `<m:eqArr><m:e><m:r><m:t>a</m:t></m:r></m:e><m:e><m:r><m:t>b</m:t></m:r></m:e></m:eqArr>`,
    ));
    expect(tex).toContain("\\begin{gathered}");
  });
});
