import { describe, it, expect } from "vitest";
import { parsePerson, parsePersonList } from "../../src/core/structure/name-parser.js";
import { parseAffiliationLiteral, matchCountry } from "../../src/core/structure/countries.js";
import { decideHeading, classifyDeclarationHeading } from "../../src/core/structure/headings.js";
import { parseReferenceLine, extractDoi } from "../../src/core/citations/reference-parser.js";
import { scanTypedCitations, linkTypedCitation } from "../../src/core/citations/typed.js";
import { makePara } from "../helpers/ir-fixtures.js";

describe("name parsing (R8.3.4, P4)", () => {
  it("keeps particles and never reorders", () => {
    const p = parsePerson("van der Berg, Anna Maria");
    expect(p.particle).toBe("van der");
    expect(p.family).toBe("Berg");
    expect(p.given).toBe("Anna Maria");
    expect(p.literal).toBe("van der Berg, Anna Maria");
  });

  it("parses Given Family order", () => {
    const p = parsePerson("Anna Maria van der Berg");
    expect(p.family).toBe("Berg");
    expect(p.particle).toBe("van der");
    expect(p.given).toBe("Anna Maria");
  });

  it("extracts ORCID and email", () => {
    const p = parsePerson("John Smith (0000-0002-1234-5678), j.smith@example.edu");
    expect(p.orcid).toBe("0000-0002-1234-5678");
    expect(p.email).toBe("j.smith@example.edu");
  });

  it("keeps organisations literal", () => {
    const p = parsePerson("World Health Organization");
    expect(p.literal).toBe("World Health Organization");
    expect(p.family).toBeNull();
  });

  it("splits lists on separators", () => {
    const list = parsePersonList("J. Smith and L. Chen, A. Kumar");
    expect(list.length).toBe(3);
  });
});

describe("affiliation parsing (R8.3.5)", () => {
  it("matches English country suffixes", () => {
    const a = parseAffiliationLiteral("Department of Physics, University of Cairo, Cairo 12345, Egypt");
    expect(a.country).toBe("Egypt");
    expect(a.countryIso).toBe("EG");
    expect(a.organization).toMatch(/University of Cairo/);
    expect(a.city?.toLowerCase()).toContain("cairo");
  });

  it("matches Chinese and Arabic country names", () => {
    expect(matchCountry("Tsinghua University，北京，中国")?.country.zh).toBe("中国");
    expect(matchCountry("جامعة القاهرة، مصر")?.country.ar).toBe("مصر");
    const a = parseAffiliationLiteral("清华大学，北京 100084，中国");
    expect(a.countryIso).toBe("CN");
  });

  it("matches US states pattern", () => {
    const a = parseAffiliationLiteral("Dept. of Chemistry, MIT, Cambridge, MA 02139, USA");
    expect(a.countryIso).toBe("US");
    expect(a.state).toBe("MA");
    expect(a.postcode).toBe("02139");
  });

  it("leaves unmatched countries literal (P4)", () => {
    const a = parseAffiliationLiteral("Somewhere Labs, Atlantis");
    expect(a.countryIso).toBeNull();
    expect(a.literal).toContain("Atlantis");
  });
});

describe("heading decisions (R8.3.1)", () => {
  it("named heading styles win", () => {
    const d = decideHeading(makePara({ text: "Methods", styleId: "Heading2" }), null);
    expect(d.level).toBe(2);
    expect(d.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it("outline level wins over bold text", () => {
    const d = decideHeading(makePara({ text: "Results", outlineLevel: 1 }), null);
    expect(d.level).toBe(2);
  });

  it("bold-only short lines are promoted with review confidence", () => {
    const d = decideHeading(makePara({ text: "Study Design", bold: true }), null);
    expect(d.level).toBe(2);
    expect(d.boldOnly).toBe(true);
    expect(d.confidence).toBeLessThanOrEqual(0.6);
  });

  it("long bold paragraphs are never headings", () => {
    const d = decideHeading(makePara({ text: "x".repeat(300), bold: true }), null);
    expect(d.level).toBeNull();
  });

  it("classifies declaration headings in en/zh/ar (R8.3.3)", () => {
    expect(classifyDeclarationHeading("Acknowledgements")).toBe("acknowledgements");
    expect(classifyDeclarationHeading("Funding")).toBe("funding");
    expect(classifyDeclarationHeading("Conflict of interest")).toBe("conflict-of-interest");
    expect(classifyDeclarationHeading("致谢")).toBe("acknowledgements");
    expect(classifyDeclarationHeading("利益冲突")).toBe("conflict-of-interest");
    expect(classifyDeclarationHeading("الشكر والتقدير")).toBe("acknowledgements");
    expect(classifyDeclarationHeading("التمويل")).toBe("funding");
    expect(classifyDeclarationHeading("Methods")).toBeNull();
  });
});

describe("reference-list parsing (R8.4.12)", () => {
  it("parses an IEEE-style entry", () => {
    const r = parseReferenceLine(`[7] A. B. Smith and C. D. Jones, "Some title here," Journal of Testing, vol. 12, no. 3, pp. 45-67, 2020.`);
    expect(r.method).toBe("ieee");
    expect(r.fields.title).toBe("Some title here");
    expect(r.fields.container).toContain("Journal of Testing");
    expect(r.fields.volume).toBe("12");
    expect(r.fields.pages).toBe("45--67");
    expect(r.fields.year).toBe("2020");
    expect(r.fields.authors.length).toBe(2);
  });

  it("parses an APA-style entry", () => {
    const r = parseReferenceLine("Doe, J. A., & Roe, B. (2019). A study of things. Journal of Studies, 5(2), 10–20. https://doi.org/10.1/x");
    expect(r.fields.year).toBe("2019");
    expect(r.fields.title).toContain("A study of things");
    expect(r.fields.doi).toBe("10.1/x");
    expect(r.fields.authors.length).toBeGreaterThanOrEqual(2);
  });

  it("falls back to verbatim @misc (R8.4.11)", () => {
    const r = parseReferenceLine("An utterly unstructured fragment with no clear fields whatsoever!!!");
    expect(r.method).toBe("verbatim");
    expect(r.fields.howpublished).toContain("unstructured");
    expect(r.confidence).toBeLessThan(0.5);
  });

  it("extracts DOIs in several notations", () => {
    expect(extractDoi("… https://doi.org/10.1234/abc.2020.")).toBe("10.1234/abc.2020");
    expect(extractDoi("… doi: 10.1234/xyz")).toBe("10.1234/xyz");
  });
});

describe("typed citations (R8.4.12)", () => {
  it("scans bracket numbers and ranges", () => {
    const t = scanTypedCitations("As shown in [1] and [3-5], plus [2, 9].");
    expect(t.length).toBe(3);
    expect(t[0]!.numbers).toEqual([1]);
    expect(t[1]!.numbers).toEqual([3, 4, 5]);
    expect(t[2]!.numbers).toEqual([2, 9]);
  });

  it("scans author–year patterns", () => {
    const t = scanTypedCitations("(Smith, 2020) and (Jones and Kumar, 2021; Smith et al., 2019)");
    expect(t.length).toBeGreaterThanOrEqual(2);
    expect(t[0]!.families).toContain("Smith");
    expect(t[0]!.years).toContain("2020");
  });

  it("links bracket numbers to reference entries by order", () => {
    const entries = [
      { fields: { authors: [{ family: "A", literal: "A" }], year: "2001" } },
      { fields: { authors: [{ family: "B", literal: "B" }], year: "2002" } },
    ];
    const linked = linkTypedCitation({ kind: "bracket-num", renderedText: "[1]", numbers: [1, 2], families: [], years: [], offset: 0 }, entries);
    expect(linked).toEqual([0, 1]);
  });
});
