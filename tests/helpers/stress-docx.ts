/**
 * Stress-test manuscript (Phase 5 item 31): run formatting, tables, math,
 * lists, captions, footnotes and an Arabic paragraph in one compile.
 */

import { buildDocx } from "./docx-builder.js";
import { zoteroInstruction, OMML, tinyPng } from "./docx-builder.js";

export function stressManuscriptBytes(): Uint8Array {
  const paras: Parameters<typeof buildDocx>[0]["paras"] = [
    { text: "Stress manuscript for compile verification", style: "Title" },
    { text: "Alice Rendered\u00B9, Bob Chen\u00B2" },
    { text: "\u00B9University of Cairo, Cairo, Egypt" },
    { text: "\u00B2University of Giza, Giza, Egypt" },
    { text: "Abstract", style: "Normal", bold: true },
    { text: "This stress manuscript exercises every converter path so that a single compile covers run formatting, tables, math, lists, captions, footnotes and scripts." },
    { text: "Keywords: stress test, conversion, LaTeX" },
    { text: "Introduction", style: "Heading1" },
    { runs: [{ text: "Prior work " }, { citation: zoteroInstruction() }, { text: " established the baseline with " }, { omml: OMML.fraction }, { text: " accuracy. Water boils at 10" }, { text: "6", vertAlign: "superscript" }, { text: " K and H" }, { text: "2", vertAlign: "subscript" }, { text: "O; " }, { text: "emphasized", bold: true, italic: true }, { text: ", " }, { text: "underlined", underline: true }, { text: ", " }, { text: "SmallCaps", smallCaps: true }, { text: " and " }, { text: "struck", strike: true }, { text: " runs all appear here." }] },
  ];
  for (let i = 1; i <= 30; i++) {
    paras.push({ text: `Paragraph ${i} of the stress body: it carries enough words to wrap across several lines in the compiled output, exercising the deterministic line wrapper and the paragraph spacing.` });
  }
  paras.push(
    { text: "Methods", style: "Heading1" },
    { numId: 2, text: "First numbered step" },
    { numId: 2, text: "Second numbered step" },
    { numId: 1, text: "A bullet point" },
    { ommlDisplay: `<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">${OMML.sumNary}</m:oMath>` },
    { text: "الملخص العربي: هذه فقرة عربية لاختبار دعم الخطوط والاتجاه من اليمين إلى اليسار في المحرك." },
    { text: "Results", style: "Heading1" },
    { runs: [{ text: "See the footnote" }], footnoteRef: "2" },
    { text: "Table 1: Stress measurement results.", style: "Caption" },
  );
  return buildDocx({
    paras,
    tables: [
      {
        grid: [3000, 3000, 3000],
        rows: [
          { header: true, cells: [{ text: "Model" }, { text: "Accuracy" }, { text: "Notes" }] },
          { cells: [{ text: "CNN" }, { text: "92%" }, { text: "baseline" }] },
          { cells: [{ text: "ViT" }, { text: "94%" }, { text: "ours" }] },
        ],
      },
      // a genuinely long table (xltabular path)
      {
        grid: [3000, 3000],
        rows: [
          { header: true, cells: [{ text: "Id" }, { text: "Value" }] },
          ...Array.from({ length: 30 }, (_, i) => ({ cells: [{ text: `row ${i}` }, { text: String(i * 3) }] })),
        ],
      },
    ],
    images: [{ relId: "rIdImg1", bytes: tinyPng(), name: "stress.png" }],
    footnotes: [{ id: "2", text: "This stress manuscript was preregistered for the test." }],
  });
}
