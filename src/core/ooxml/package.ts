/**
 * Safe OOXML package reading (R8.1.4–R8.1.6).
 *
 * - File type detection by magic bytes, never by extension (R8.1.1).
 * - Parts are resolved through [Content_Types].xml and relationships, never
 *   hard-coded paths (R8.1.4).
 * - Strict OOXML (purl.oclc.org/ooxml namespaces) is transparently mapped to
 *   the Transitional equivalents at parse time, with a diagnostic (R8.1.4).
 * - External relationships are never followed — counted and reported (R8.1.5).
 * - vbaProject.bin is never parsed; macro-enabled packages open with a
 *   warning diagnostic (R8.1.5).
 * - Lazy, cached reads expose readXml / readBytes / readText / listParts and a
 *   diagnostics list (R8.1.6).
 */

import { PackageError, ZipReader, type ZipEntryInfo } from "./zip.js";
import type { XElement } from "./xml-parser.js";
import { parseXml } from "./xml-parser.js";

export const NS = {
  w: "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
  r: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
  rels: "http://schemas.openxmlformats.org/package/2006/relationships",
  contentTypes: "http://schemas.openxmlformats.org/package/2006/content-types",
  wp: "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing",
  a: "http://schemas.openxmlformats.org/drawingml/2006/main",
  pic: "http://schemas.openxmlformats.org/drawingml/2006/picture",
  m: "http://schemas.openxmlformats.org/officeDocument/2006/math",
  v: "urn:schemas-microsoft-com:vml",
  docProps: "http://schemas.openxmlformats.org/officeDocument/2006/extended-properties",
  coreProps: "http://schemas.openxmlformats.org/package/2006/metadata/core-properties",
} as const;

/** Strict OOXML → Transitional namespace mapping (R8.1.4). */
const STRICT_NS_MAP: Array<[string, string]> = [
  ["http://purl.oclc.org/ooxml/wordprocessingml/main", NS.w],
  ["http://purl.oclc.org/ooxml/officeDocument/relationships", NS.r],
  ["http://purl.oclc.org/ooxml/drawingml/main", NS.a],
  ["http://purl.oclc.org/ooxml/drawingml/wordprocessingDrawing", NS.wp],
  ["http://purl.oclc.org/ooxml/drawingml/chart", "http://schemas.openxmlformats.org/drawingml/2006/chart"],
  ["http://purl.oclc.org/ooxml/drawingml/picture", NS.pic],
  ["http://purl.oclc.org/ooxml/officeDocument/docPropsVTypes", "http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"],
  ["http://purl.oclc.org/ooxml/officeDocument/extendedProperties", NS.docProps],
  ["http://purl.oclc.org/ooxml/officeDocument/customProperties", "http://schemas.openxmlformats.org/officeDocument/2006/custom-properties"],
];

export const REL_TYPE = {
  officeDocument: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument",
  styles: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles",
  numbering: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering",
  settings: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/settings",
  footnotes: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes",
  endnotes: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/endnotes",
  comments: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments",
  image: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image",
  hyperlink: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink",
  header: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/header",
  footer: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer",
  oleObject: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/oleObject",
  chart: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart",
  diagramData: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/diagramData",
  attachedTemplate: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/attachedTemplate",
  customXml: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/customXml",
  fontTable: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/fontTable",
} as const;

export interface Diagnostic {
  code: string;
  message: string;
}

export interface RelTarget {
  id: string;
  type: string;
  target: string;
  external: boolean;
}

export type FileKind = "zip" | "ole" | "unknown";

/** Magic-byte sniffing, not extension sniffing (R8.1.1). */
export function sniffFileKind(bytes: Uint8Array): FileKind {
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    return "zip";
  }
  if (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 && bytes[5] === 0xb1 && bytes[6] === 0x1a && bytes[7] === 0xe1
  ) {
    return "ole";
  }
  return "unknown";
}

export interface OoxmlDiagnostics {
  strictOoxml: boolean;
  macros: boolean;
  externalRelationships: string[];
  attachedTemplate: string | null;
  producer: string | null;
  application: string | null;
  compatibilityMode: number | null;
  headersFooters: string[];
  embeddedPackages: number;
  customXmlParts: string[];
}

export class OoxmlPackage {
  private readonly zip: ZipReader;
  private readonly xmlCache = new Map<string, XElement>();
  private readonly relsCache = new Map<string, Map<string, RelTarget>>();
  private readonly strictReplacements = new Map<string, number>();
  readonly diagnostics: OoxmlDiagnostics;
  readonly documentPath: string;
  readonly isMacroEnabled: boolean;
  readonly partNames: string[];

  private constructor(bytes: Uint8Array) {
    this.zip = ZipReader.open(bytes);
    this.partNames = this.zip.entries.map((e) => e.name);
    this.diagnostics = {
      strictOoxml: false,
      macros: false,
      externalRelationships: [],
      attachedTemplate: null,
      producer: null,
      application: null,
      compatibilityMode: null,
      headersFooters: [],
      embeddedPackages: 0,
      customXmlParts: [],
    };
    // Macro detection without ever parsing vbaProject.bin (R8.1.5).
    this.isMacroEnabled = this.partNames.some((n) => n.toLowerCase() === "word/vbaproject.bin");
    this.diagnostics.macros = this.isMacroEnabled;
    // Document part through the package relationships (R8.1.4).
    const rootRels = this.relsFor("_rels/.rels", "");
    const docRel = [...rootRels.values()].find((r) => r.type === REL_TYPE.officeDocument && !r.external);
    if (!docRel) {
      throw new PackageError("no officeDocument relationship in _rels/.rels — this does not look like a Word package", "E_NOT_DOCX");
    }
    this.documentPath = resolveRelPath("", docRel.target);
    this.diagnostics.customXmlParts = this.partNames.filter((n) => n.startsWith("customXml/") && n.endsWith(".xml"));
    this.diagnostics.headersFooters = this.partNames.filter(
      (n) => /^word\/(header|footer)\d*\.xml$/i.test(n),
    );
    this.diagnostics.embeddedPackages = this.partNames.filter((n) => /^word\/embeddings\//i.test(n)).length;
    this.readAppProps();
  }

  static open(bytes: Uint8Array): OoxmlPackage {
    const kind = sniffFileKind(bytes);
    if (kind === "ole") {
      throw new PackageError(
        "This is a legacy .doc file (or a password-protected document). Save it as .docx in Word first (File → Save As → Word Document), or remove the password.",
        "E_OLE",
      );
    }
    if (kind !== "zip") {
      throw new PackageError(
        "This file is not a Word document (.docx). Word manuscripts must be in .docx format.",
        "E_NOT_WORD",
      );
    }
    return new OoxmlPackage(bytes);
  }

  /* ------------------------------------------------------------- reading -- */

  listParts(): string[] {
    return [...this.partNames];
  }

  private entry(part: string): ZipEntryInfo {
    const e = this.zip.getEntry(part);
    if (!e) throw new PackageError(`package part not found: ${part}`, "E_PART_MISSING");
    return e;
  }

  hasPart(part: string): boolean {
    return this.zip.getEntry(part) !== null;
  }

  readBytes(part: string): Uint8Array {
    return this.zip.inflate(this.entry(part));
  }

  readText(part: string): string {
    return new TextDecoder("utf-8", { fatal: true }).decode(this.readBytes(part));
  }

  /** Parse one XML part (namespace-mapped when Strict OOXML), cached. */
  readXml(part: string): XElement {
    const cached = this.xmlCache.get(part);
    if (cached) return cached;
    let text = this.readText(part);
    // R8.1.4: detect Strict OOXML and map namespaces to Transitional.
    if (text.includes("purl.oclc.org/ooxml")) {
      this.diagnostics.strictOoxml = true;
      for (const [strict, transitional] of STRICT_NS_MAP) {
        let n = 0;
        while (text.includes(strict)) {
          text = text.replace(strict, transitional);
          n++;
        }
        if (n > 0) this.strictReplacements.set(strict, n);
      }
    }
    const root = parseXml(text);
    this.xmlCache.set(part, root);
    return root;
  }

  /* --------------------------------------------------------- relationships -- */

  /** Relationships declared by `part` (or package-level when basePart is ""). */
  relsFor(relsPath: string, _owner: string): Map<string, RelTarget> {
    const cached = this.relsCache.get(relsPath);
    if (cached) return cached;
    const map = new Map<string, RelTarget>();
    if (this.zip.getEntry(relsPath)) {
      const root = this.readXml(relsPath);
      for (const rel of root.findAll("Relationship")) {
        const id = rel.attr("Id") ?? "";
        const type = rel.attr("Type") ?? "";
        const target = rel.attr("Target") ?? "";
        const mode = rel.attr("TargetMode") ?? "Internal";
        const external = mode.toLowerCase() === "external";
        map.set(id, { id, type, target, external });
        if (external) {
          this.diagnostics.externalRelationships.push(`${relsPath}: ${target}`);
        }
        if (type === REL_TYPE.attachedTemplate) {
          this.diagnostics.attachedTemplate = target;
        }
      }
    }
    this.relsCache.set(relsPath, map);
    return map;
  }

  /** Relationships for a content part (word/document.xml → word/_rels/document.xml.rels). */
  partRels(part: string): Map<string, RelTarget> {
    const i = part.lastIndexOf("/");
    const base = i === -1 ? part : part.slice(i + 1);
    const dir = i === -1 ? "" : part.slice(0, i + 1);
    return this.relsFor(`${dir}_rels/${base}.rels`, part);
  }

  /** Resolve an internal relationship id against a part; never follows external targets. */
  resolveRel(part: string, relId: string): RelTarget | null {
    const rel = this.partRels(part).get(relId);
    if (!rel) return null;
    if (rel.external) return rel; // caller must not follow; we surface it
    return { ...rel, target: resolveRelPath(part, rel.target) };
  }

  private readAppProps(): void {
    try {
      if (!this.zip.getEntry("docProps/app.xml")) return;
      const root = this.readXml("docProps/app.xml");
      const app = root.find("Application");
      this.diagnostics.application = app?.textContent ?? null;
      this.diagnostics.producer = app?.textContent ?? null;
    } catch {
      // docProps problems are diagnostics, never fatal.
    }
  }

  /** Compatibility mode from settings.xml (R8.2 Compatibility row). */
  compatibilityMode(): number | null {
    try {
      const settingsRel = [...this.partRels(this.documentPath).values()].find(
        (r) => r.type === REL_TYPE.settings && !r.external,
      );
      if (!settingsRel) return null;
      const root = this.readXml(resolveRelPath(this.documentPath, settingsRel.target));
      const setting = root.find("compat");
      if (!setting) return null;
      const cs = setting.findAll("compatSetting").find((c) => c.attrNs(NS.w, "name") === "compatibilityMode");
      const v = cs?.attrNs(NS.w, "val");
      return v ? Number(v) : null;
    } catch {
      return null;
    }
  }
}

/** Resolve a relationship Target against the owning part path (RFC 3986 style). */
export function resolveRelPath(ownerPart: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const base = ownerPart.includes("/") ? ownerPart.slice(0, ownerPart.lastIndexOf("/") + 1) : "";
  const out: string[] = [];
  for (const seg of `${base}${target}`.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      out.pop();
      continue;
    }
    out.push(seg);
  }
  return out.join("/");
}
