import { describe, it, expect } from "vitest";
import { parseXml } from "../../src/core/ooxml/xml-parser.js";
import { parseFields } from "../../src/core/fields/field-parser.js";
import { fieldOccurrence } from "../../src/core/citations/extractors.js";
import { zoteroInstruction, mendeleyLegacyInstruction } from "../helpers/docx-builder.js";
import { bibIdentity, mergeByIdentity } from "../../src/core/citations/identity.js";
import { assignCiteKeys } from "../../src/core/citations/citekeys.js";
import { emitRefsBib, formatBibAuthor } from "../../src/core/citations/bib.js";
import type { RefItem } from "../../src/core/model/ir.js";
import { emptyBibFields } from "../../src/core/model/ir.js";

function fieldsFromInstruction(instr: string) {
  const xml = `<w:p xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:r><w:fldChar w:fldCharType="begin"/></w:r>
    <w:r><w:instrText xml:space="preserve">${instr.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</w:instrText></w:r>
    <w:r><w:fldChar w:fldCharType="separate"/></w:r>
    <w:r><w:t>(Rendered, 2020)</w:t></w:r>
    <w:r><w:fldChar w:fldCharType="end"/></w:r>
  </w:p>`;
  const p = parseXml(xml);
  return parseFields([p]);
}

describe("field parser (R8.4.1)", () => {
  it("concatenates instrText across runs", () => {
    const xml = `<w:p xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:r><w:fldChar w:fldCharType="begin"/></w:r>
      <w:r><w:instrText xml:space="preserve"> ADDIN </w:instrText></w:r>
      <w:r><w:instrText xml:space="preserve">ZOTERO_ITEM </w:instrText></w:r>
      <w:r><w:fldChar w:fldCharType="separate"/></w:r>
      <w:r><w:t>(A, 2020)</w:t></w:r>
      <w:r><w:fldChar w:fldCharType="end"/></w:r>
    </w:p>`;
    const [f] = parseFields([parseXml(xml)]);
    expect(f!.instruction).toBe(" ADDIN ZOTERO_ITEM ");
    expect(f!.resultText).toBe("(A, 2020)");
  });

  it("tracks nesting depth and offsets", () => {
    const xml = `<w:p xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:r><w:t>before</w:t></w:r>
      <w:r><w:fldChar w:fldCharType="begin"/></w:r>
      <w:r><w:fldChar w:fldCharType="begin"/></w:r>
      <w:r><w:instrText>inner</w:instrText></w:r>
      <w:r><w:fldChar w:fldCharType="end"/></w:r>
      <w:r><w:instrText>outer</w:instrText></w:r>
      <w:r><w:fldChar w:fldCharType="end"/></w:r>
    </w:p>`;
    const fs = parseFields([parseXml(xml)]);
    expect(fs.map((f) => f.depth).sort()).toEqual([1, 2]);
    expect(fs[0]!.startOffset).toBe(6);
  });
});

describe("citation extractors (R8.4)", () => {
  it("extracts Zotero CSL items", () => {
    const [f] = fieldsFromInstruction(zoteroInstruction());
    const occ = fieldOccurrence(f!, new Map(), []);
    expect(occ.family).toBe("zotero");
    expect(occ.items).toHaveLength(1);
    expect(occ.items[0]!.fields.doi).toBe("10.1234/example.2020");
    expect(occ.items[0]!.fields.authors[0]!.family).toBe("Rendered");
    expect(occ.items[0]!.fields.pages).toBe("45--67");
  });

  it("extracts Mendeley legacy items and detects edits (R8.4.3)", () => {
    const [f] = fieldsFromInstruction(mendeleyLegacyInstruction());
    const occ = fieldOccurrence(f!, new Map(), []);
    expect(occ.family).toBe("mendeley-legacy");
    // the crafted rendered text differs from previouslyFormattedCitation → flagged (R8.4.3)
    expect(occ.edited).toBe(true);
    expect(occ.items[0]!.fields.title).toBe("Statistical Methods");
  });

  it("flags edited Mendeley citations when the rendered text diverges", () => {
    const json = JSON.stringify({
      citationItems: [{ id: 1, itemData: { type: "article-journal", title: "T", author: [{ family: "X", given: "Y" }], issued: { "date-parts": [[2001]] } } }],
      mendeley: { formattedCitation: "(X, 2001)", previouslyFormattedCitation: "(X, 2001)" },
    });
    const [f] = fieldsFromInstruction(` ADDIN CSL_CITATION${json} `);
    // simulate an edited rendered text
    const occ = fieldOccurrence({ ...f!, resultText: "(X, 2001; see also p. 3)" }, new Map(), []);
    expect(occ.edited).toBe(true);
  });

  it("maps Word source fields (CITATION Tag) from customXml", () => {
    const xml = `<w:p xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:r><w:fldChar w:fldCharType="begin"/></w:r>
      <w:r><w:instrText xml:space="preserve"> CITATION Smith2020 \\l 1033 </w:instrText></w:r>
      <w:r><w:fldChar w:fldCharType="separate"/></w:r>
      <w:r><w:t>(Smith, 2020)</w:t></w:r>
      <w:r><w:fldChar w:fldCharType="end"/></w:r>
    </w:p>`;
    const [f] = parseFields([parseXml(xml)]);
    const sources = new Map([
      [
        "Smith2020",
        {
          ...emptyBibFields(),
          type: "JournalArticle",
          title: "A Word-sourced article",
          year: "2020",
          authors: [{ literal: "J. Smith", family: "Smith", given: "John", particle: null, suffix: null, sequence: "first" as const, organization: false }],
        },
      ],
    ]);
    const occ = fieldOccurrence(f!, sources, []);
    expect(occ.family).toBe("word-source");
    expect(occ.items[0]!.fields.title).toBe("A Word-sourced article");
  });
});

describe("identity + cite keys (R8.4.5, R8.4.6)", () => {
  const item = (over: Partial<ReturnType<typeof emptyBibFields>>): RefItem => ({
    id: "",
    key: "",
    family: "zotero",
    entryType: "article",
    fields: { ...emptyBibFields(), ...over },
    confidence: 0.9,
    origin: "rule",
    editedCitation: false,
    mergeNotes: [],
    uncited: false,
  });

  it("identity precedence: doi > pmid > arxiv > isbn > text", () => {
    expect(bibIdentity({ ...emptyBibFields(), doi: "10.1/x", title: "A" })).toBe("doi:10.1/x");
    expect(bibIdentity({ ...emptyBibFields(), doi: "https://doi.org/10.1/x" })).toBe("doi:10.1/x");
    expect(bibIdentity({ ...emptyBibFields(), pmid: "123", title: "A" })).toBe("pmid:123");
    expect(bibIdentity({ ...emptyBibFields(), arxiv: "2401.1", title: "A" })).toBe("arxiv:2401.1");
    expect(bibIdentity({ ...emptyBibFields(), isbn: "978-0", title: "A" })).toBe("isbn:9780");
    const t = bibIdentity({ ...emptyBibFields(), title: "A very good title", year: "2001", authors: [{ literal: "A", family: "Doe", given: null, particle: null, suffix: null, sequence: "first", organization: false }] });
    expect(t).toMatch(/^text:doe\|2001\|a very good title/);
  });

  it("exact identity merges, richer record wins (R8.4.5)", () => {
    const a = item({ title: "T", year: "2020", doi: "10.1/z", authors: [{ literal: "Doe", family: "Doe", given: "J", particle: null, suffix: null, sequence: "first", organization: false }] });
    const b = item({ title: "T", year: "2020", doi: "10.1/z", url: "https://example.org/paper", authors: [{ literal: "Doe", family: "Doe", given: "J", particle: null, suffix: null, sequence: "first", organization: false }] });
    const merged = mergeByIdentity([a, b]);
    expect(merged.items.size).toBe(1);
    const [m] = merged.items.values();
    expect(m!.fields.doi).toBe("10.1/z");
    expect(m!.mergeNotes.length).toBeGreaterThan(0);
  });

  it("cite keys: ascii fold, year, title word (R8.4.6)", () => {
    const keys = assignCiteKeys([
      { id: "1", fields: { ...emptyBibFields(), title: "Learning deep things", year: "2021", authors: [{ literal: "Müller", family: "Müller", given: "H", particle: null, suffix: null, sequence: "first" as const, organization: false }] } },
    ]);
    expect(keys.get("1")).toBe("muller2021learning");
  });

  it("cite keys: non-Latin family → ref+hash (R8.4.6)", () => {
    const keys = assignCiteKeys([
      { id: "1", fields: { ...emptyBibFields(), title: "一些研究", year: "2021", authors: [{ literal: "王", family: "王", given: null, particle: null, suffix: null, sequence: "first", organization: false }] } },
    ]);
    expect(keys.get("1")).toMatch(/^ref[0-9a-f]{8}$/);
  });

  it("collisions get stable letter suffixes", () => {
    const fields = () => ({ ...emptyBibFields(), title: "Same title", year: "2001", authors: [{ literal: "Doe", family: "Doe", given: null, particle: null, suffix: null, sequence: "first" as const, organization: false }] });
    const keys = assignCiteKeys([{ id: "a", fields: fields() }, { id: "b", fields: fields() }]);
    const [k1, k2] = [keys.get("a") ?? "x", keys.get("b") ?? "y"].sort() as [string, string];
    expect(k1).not.toBe(k2);
    expect(k2.endsWith("a") || k2.endsWith("b")).toBe(true);
  });

  it("locked keys win verbatim (P6)", () => {
    const keys = assignCiteKeys([{ id: "x", fields: emptyBibFields() }], { locked: { x: "my-custom-key" } });
    expect(keys.get("x")).toBe("my-custom-key");
  });
});

describe("refs.bib emission (R8.4.7)", () => {
  it("formats von Last, Jr, First", () => {
    expect(formatBibAuthor({ family: " Berg", given: "Anna Maria", particle: "van der", suffix: null, literal: "van der Berg, Anna Maria", organization: false }).trim()).toBe("van der Berg, Anna Maria");
    expect(formatBibAuthor({ family: "Smith", given: "J.", particle: null, suffix: "Jr", literal: "Smith, Jr, J.", organization: false })).toBe("Smith, Jr, J.");
    expect(formatBibAuthor({ family: "ACME", given: null, particle: null, suffix: null, literal: "ACME Corp", organization: true })).toBe("{ACME Corp}");
  });

  it("emits sorted entries with double-braced titles and -- page ranges", () => {
    const items: RefItem[] = [
      {
        id: "1",
        key: "zz",
        family: "zotero",
        entryType: "article",
        fields: { ...emptyBibFields(), title: "A Study", year: "2020", pages: "45-67", authors: [{ literal: "Doe, J", family: "Doe", given: "J", particle: null, suffix: null, sequence: "first", organization: false }] },
        confidence: 1,
        origin: "rule",
        editedCitation: false,
        mergeNotes: [],
        uncited: false,
      },
      {
        id: "2",
        key: "aa",
        family: "typed",
        entryType: "book",
        fields: { ...emptyBibFields(), title: "B Book", year: "1999", publisher: "Press" },
        confidence: 1,
        origin: "rule",
        editedCitation: false,
        mergeNotes: [],
        uncited: false,
      },
    ];
    const bib = emitRefsBib(items);
    const idxB = bib.indexOf("@book{aa");
    const idxA = bib.indexOf("@article{zz");
    expect(idxB).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeLessThan(idxA);
    expect(bib).toContain("title = {{A Study}}");
    expect(bib).toContain("pages = {45--67}");
    expect(bib).not.toContain("abstract");
  });
});

describe("mergeByIdentity keeps identity ids (Phase 1 item 3)", () => {
  it("a richer later duplicate gets the shared identity id, not \"\"", () => {
    const base = { ...emptyBibFields(), type: "article-journal", title: "Baseline galaxy study", year: "2020" };
    base.authors = [{ literal: "Smith", family: "Smith", given: null, particle: null, suffix: null, sequence: "first", organization: false }];
    const doi = "10.1234/x";
    const thin: RefItem = {
      id: "", key: "", family: "typed", entryType: "article", fields: { ...base, doi },
      confidence: 0.6, origin: "rule", editedCitation: false, mergeNotes: [], uncited: false,
    };
    const rich: RefItem = {
      id: "", key: "", family: "zotero", entryType: "article", fields: { ...base, doi, container: "Journal of Examples", volume: "12", pages: "45-67" },
      confidence: 0.95, origin: "rule", editedCitation: false, mergeNotes: [], uncited: false,
    };
    const { items } = mergeByIdentity([thin, rich]);
    expect(items.size).toBe(1);
    const only = [...items.values()][0]!;
    // the richer later record won the merge — its stored id must be the map key
    expect(only.id).not.toBe("");
    expect([...items.keys()][0]).toBe(only.id);
  });
});

describe("refs.bib escaping (Phase 2 item 9)", () => {
  it("escapes & and % (and other TeX specials) in field values", () => {
    const f = emptyBibFields();
    f.type = "article-journal";
    f.title = "Smith & Jones: 100% certainty";
    f.container = "Journal of R&D 50% off";
    f.year = "2020";
    f.authors = [{ literal: "Smith, A", family: "Smith", given: "A", particle: null, suffix: null, sequence: "first", organization: false }];
    const item: RefItem = {
      id: "text:smith|2020|test", key: "smith2020certainty", family: "typed", entryType: "article",
      fields: f, confidence: 0.9, origin: "rule", editedCitation: false, mergeNotes: [], uncited: false,
    };
    const bib = emitRefsBib([item]);
    expect(bib).toContain("Smith \\& Jones: 100\\% certainty");
    expect(bib).toContain("Journal of R\\&D 50\\% off");
    expect(bib).not.toMatch(/title = \{[^}]*[^\\]&/);
  });
});
