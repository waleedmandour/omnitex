/**
 * Synthetic .docx builder for tests and examples: emits a minimal but valid
 * OOXML package from structured input. Used by the unit suite and to generate
 * examples/hello-manuscript.docx. No external dependency — uses the same
 * deterministic zip writer as the exporter.
 */

import type { ZipInput } from "../../src/core/ooxml/zip.js";
import { buildZip, crc32 } from "../../src/core/ooxml/zip.js";
import { deflateSync } from "node:zlib";

export interface BuilderRun {
  text?: string;
  bold?: boolean | undefined;
  italic?: boolean | undefined;
  vertAlign?: "superscript" | "subscript" | undefined;
  underline?: string | boolean | undefined;
  smallCaps?: boolean | undefined;
  strike?: boolean | undefined;
  sym?: { font: string; char: string } | undefined;
  omml?: string;
  citation?: string;
  fldSimple?: { instr: string; result: string };
}

export interface BuilderPara {
  text?: string;
  style?: string;
  bold?: boolean;
  italic?: boolean;
  outline?: number;
  numId?: number;
  ilvl?: number;
  footnoteRef?: string;
  runs?: BuilderRun[];
  bookmark?: string;
  drawing?: { relId: string; cx: number; cy: number };
  fld?: { instr: string; result: string };
  ommlDisplay?: string;
}

export interface BuilderTable {
  grid: number[];
  rows: Array<{ header?: boolean; cells: Array<{ text: string; gridSpan?: number; vMerge?: "restart" | "continue" }> }>;
}

export interface BuilderDoc {
  paras: BuilderPara[];
  tables?: BuilderTable[];
  images?: Array<{ relId: string; bytes: Uint8Array; name: string }>;
  footnotes?: Array<{ id: string; text: string }>;
  sdtCites?: Array<{ paraIndex: number; tag: string; rendered: string }>;
  instrTexts?: string[];
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function runXml(p: BuilderRun): string {
  const rprBits: string[] = [];
  if (p.bold) rprBits.push("<w:b/>");
  if (p.italic) rprBits.push("<w:i/>");
  if (p.vertAlign) rprBits.push(`<w:vertAlign w:val="${p.vertAlign}"/>`);
  if (p.underline) rprBits.push(`<w:u w:val="${p.underline === true ? "single" : p.underline}"/>`);
  if (p.smallCaps) rprBits.push("<w:smallCaps/>");
  if (p.strike) rprBits.push("<w:strike/>");
  const rpr = rprBits.length > 0 ? `<w:rPr>${rprBits.join("")}</w:rPr>` : "";
  if (p.sym !== undefined) {
    return `<w:r><w:sym w:font="${esc(p.sym.font)}" w:char="${esc(p.sym.char)}"/></w:r>`;
  }
  if (p.omml !== undefined) {
    return `<m:oMath>${p.omml}</m:oMath>`;
  }
  if (p.citation !== undefined) {
    return `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r>${rpr}<w:instrText xml:space="preserve">${esc(p.citation)}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r>${rpr}<w:t>${esc("(Rendered, 2020)")}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`;
  }
  if (p.fldSimple) {
    return `<w:fldSimple w:instr="${esc(p.fldSimple.instr)}"><w:r><w:t>${esc(p.fldSimple.result)}</w:t></w:r></w:fldSimple>`;
  }
  return `<w:r>${rpr}<w:t xml:space="preserve">${esc(p.text ?? "")}</w:t></w:r>`;
}

function paraXml(p: BuilderPara): string {
  const pprBits: string[] = [];
  if (p.style) pprBits.push(`<w:pStyle w:val="${esc(p.style)}"/>`);
  if (p.outline !== undefined) pprBits.push(`<w:outlineLvl w:val="${p.outline}"/>`);
  if (p.numId !== undefined) pprBits.push(`<w:numPr><w:ilvl w:val="${p.ilvl ?? 0}"/><w:numId w:val="${p.numId}"/></w:numPr>`);
  const ppr = pprBits.length > 0 || p.bookmark ? `<w:pPr>${pprBits.join("")}</w:pPr>` : "";
  const bm = p.bookmark ? `<w:bookmarkStart w:id="1" w:name="${esc(p.bookmark)}"/><w:bookmarkEnd w:id="1"/>` : "";
  const drawing = p.drawing
    ? `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${p.drawing.cx}" cy="${p.drawing.cy}"/><wp:docPr id="1" name="Picture 1"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:blipFill><a:blip r:embed="${esc(p.drawing.relId)}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${p.drawing.cx}" cy="${p.drawing.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
    : "";
  const displayMath = p.ommlDisplay ? `<m:oMathPara>${p.ommlDisplay}</m:oMathPara>` : "";
  const field =
    p.fld
      ? `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve">${esc(p.fld.instr)}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>${esc(p.fld.result)}</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r>`
      : "";
  const runs = p.runs ? p.runs.map(runXml).join("") : p.text !== undefined ? runXml({ text: p.text, bold: p.bold, italic: p.italic }) : "";
  const fnRef = p.footnoteRef ? `<w:r><w:footnoteReference w:id="${esc(p.footnoteRef)}"/></w:r>` : "";
  return `<w:p>${ppr}${bm}${displayMath}${runs}${fnRef}${drawing}${field}</w:p>`;
}

function tableXml(t: BuilderTable): string {
  const grid = t.grid.map((w) => `<w:gridCol w:w="${w}"/>`).join("");
  const rows = t.rows
    .map((r) => {
      const cells = r.cells
        .map((c) => {
          const tcPr =
            c.gridSpan || c.vMerge
              ? `<w:tcPr>${c.gridSpan ? `<w:gridSpan w:val="${c.gridSpan}"/>` : ""}${c.vMerge ? `<w:vMerge w:val="${c.vMerge}"/>` : ""}</w:tcPr>`
              : "";
          return `<w:tc>${tcPr}<w:p><w:r><w:t>${esc(c.text)}</w:t></w:r></w:p></w:tc>`;
        })
        .join("");
      const trPr = r.header ? "<w:trPr><w:tblHeader/></w:trPr>" : "";
      return `<w:tr>${trPr}${cells}</w:tr>`;
    })
    .join("");
  return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="0" w:type="auto"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`;
}

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Default Extension="png" ContentType="image/png"/>
<Default Extension="jpeg" ContentType="image/jpeg"/>
<Default Extension="jpg" ContentType="image/jpeg"/>
<Default Extension="emf" ContentType="image/x-emf"/>
<Default Extension="bin" ContentType="application/vnd.openxmlformats-officedocument.oleObject"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>
<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>
</Types>`;

const ROOT_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${W}>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Caption"><w:name w:val="caption"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
</w:styles>`;

const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${W}>
<w:num w:numId="1"><w:abstractNumId w:val="1"/></w:num>
<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum>
<w:num w:numId="2"><w:abstractNumId w:val="2"/></w:num>
<w:abstractNum w:abstractNumId="2"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>
</w:numbering>`;

export function buildDocx(doc: BuilderDoc, opts: { producer?: string } = {}): Uint8Array {
  const rels: string[] = [
    `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>`,
    `<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/>`,
    ...(doc.instrTexts ?? []).map(() => ``),
  ];
  doc.images?.forEach((img, i) => {
    rels.push(`<Relationship Id="${esc(img.relId)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${esc(img.name)}"/>`);
    void i;
  });
  const documentRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join("")}</Relationships>`;

  const body: string[] = [];
  doc.paras.forEach((p, i) => {
    body.push(paraXml(p));
    const sdt = doc.sdtCites?.find((s) => s.paraIndex === i);
    if (sdt) {
      body.push(
        `<w:sdt><w:sdtPr><w:tag w:val="${esc(sdt.tag)}"/></w:sdtPr><w:sdtContent><w:r><w:t>${esc(sdt.rendered)}</w:t></w:r></w:sdtContent></w:sdt>`,
      );
    }
  });
  for (const t of doc.tables ?? []) body.push(tableXml(t));

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${W}><w:body>${body.join("")}<w:sectPr/></w:body></w:document>`;

  const footnotes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes ${W}>
<w:footnote w:type="separator" w:id="0"><w:p/></w:footnote>
<w:footnote w:type="continuationSeparator" w:id="1"><w:p/></w:footnote>
${(doc.footnotes ?? []).map((f) => `<w:footnote w:id="${f.id}"><w:p><w:r><w:t>${esc(f.text)}</w:t></w:r></w:p></w:footnote>`).join("")}
</w:footnotes>`;

  const app = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>${esc(opts.producer ?? "Microsoft Office Word")}</Application></Properties>`;

  const files: ZipInput[] = [
    { name: "[Content_Types].xml", data: new TextEncoder().encode(CONTENT_TYPES) },
    { name: "_rels/.rels", data: new TextEncoder().encode(ROOT_RELS) },
    { name: "word/document.xml", data: new TextEncoder().encode(document) },
    { name: "word/_rels/document.xml.rels", data: new TextEncoder().encode(documentRels) },
    { name: "word/styles.xml", data: new TextEncoder().encode(STYLES) },
    { name: "word/numbering.xml", data: new TextEncoder().encode(NUMBERING) },
    { name: "word/footnotes.xml", data: new TextEncoder().encode(footnotes) },
    { name: "docProps/app.xml", data: new TextEncoder().encode(app) },
  ];
  for (const img of doc.images ?? []) {
    files.push({ name: `word/media/${img.name}`, data: img.bytes });
  }
  return buildZip(files);
}

/* ---------------------------------------------------------------- assets -- */

/** A tiny valid 1×1 PNG (blue pixel) — built here so tests are self-contained. */
export function tinyPng(): Uint8Array {
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, 1);
  dv.setUint32(4, 1);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  const raw = new Uint8Array([0, 0, 0, 255]);
  const idat = deflateSync(raw);
  const chunk = (type: string, data: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + data.length);
    const dvv = new DataView(out.buffer);
    dvv.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    const crcInput = new Uint8Array(4 + data.length);
    for (let i = 0; i < 4; i++) crcInput[i] = type.charCodeAt(i);
    crcInput.set(data, 4);
    dvv.setUint32(8 + data.length, crc32(crcInput));
    return out;
  };
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [sig, chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", new Uint8Array(0))];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const part of parts) {
    out.set(part, off);
    off += part.length;
  }
  return out;
}

/* ------------------------------------------------------------- OMML bits -- */

export const OMML = {
  fraction: `<m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f>`,
  sup: `<m:sSup><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup>`,
  sub: `<m:sSub><m:e><m:r><m:t>x</m:t></m:r></m:e><m:sub><m:r><m:t>i</m:t></m:r></m:sub></m:sSub>`,
  sqrt: `<m:rad><m:radPr><m:degHide m:val="on"/></m:radPr><m:deg/><m:e><m:r><m:t>x</m:t></m:r></m:e></m:rad>`,
  sumNary: `<m:nary><m:naryPr><m:chr m:val="∑"/><m:limHide m:val="on"/></m:naryPr><m:sub><m:r><m:t>i</m:t></m:r></m:sub><m:sup><m:r><m:t>n</m:t></m:r></m:sup><m:e><m:r><m:t>x</m:t></m:r></m:e></m:nary>`,
  integral: `<m:nary><m:naryPr><m:limHide m:val="on"/></m:naryPr><m:sub><m:r><m:t>a</m:t></m:r></m:sub><m:sup><m:r><m:t>b</m:t></m:r></m:sup><m:e><m:r><m:t>f</m:t></m:r></m:e></m:nary>`,
  matrix: `<m:mat><m:mPr/><m:mr><m:e><m:r><m:t>a</m:t></m:r></m:e><m:e><m:r><m:t>b</m:t></m:r></m:e></m:mr><m:mr><m:e><m:r><m:t>c</m:t></m:r></m:e><m:e><m:r><m:t>d</m:t></m:r></m:e></m:mr></m:mat>`,
  bbR: `<m:r><m:t>ℝ</m:t></m:r>`,
  boldX: `<m:r><m:rPr><m:sty m:val="b"/></m:rPr><m:t>x</m:t></m:r>`,
};

/* ------------------------------------------------------ citation payloads -- */

export function zoteroInstruction(): string {
  const json = JSON.stringify({
    citationItems: [
      {
        id: 1,
        itemData: {
          type: "article-journal",
          title: "Deep learning forgalaxies",
          DOI: "10.1234/example.2020",
          author: [{ family: "Rendered", given: "Alice" }],
          issued: { "date-parts": [[2020]] },
          "container-title": "Journal of Examples",
          volume: "12",
          issue: "3",
          page: "45-67",
        },
      },
    ],
  });
  return ` ADDIN ZOTERO_ITEM CSL_CITATION${json} `;
}

export function mendeleyLegacyInstruction(): string {
  const json = JSON.stringify({
    citationItems: [
      {
        id: 2,
        itemData: {
          type: "book",
          title: "Statistical Methods",
          author: [{ family: "Snowden", given: "B." }],
          issued: { "date-parts": [[2019]] },
          publisher: "Example Press",
        },
      },
    ],
    mendeley: { formattedCitation: "(Snowden, 2019)", previouslyFormattedCitation: "(Snowden, 2019)" },
  });
  return ` ADDIN CSL_CITATION${json} `;
}
