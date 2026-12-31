/**
 * The document-independent intermediate representation (IR) shared by every
 * subsystem. Structure code is pure functions over this DOM-free IR (R8.3.11).
 *
 * Confidence model (R8.9.3): values carry origin + confidence; rule results
 * enter at their computed confidence, AI results are capped at 0.7 and merge
 * to 0.9 when a rule and AI agree. P4: names are never reordered or corrected;
 * unsure values stay literal and flagged.
 */

export type Origin = "rule" | "ai" | "lookup" | "user";

export interface Inferred<T> {
  value: T;
  confidence: number; // 0..1
  origin: Origin;
}

export function maxConfidence(...vals: Array<number | null | undefined>): number {
  return vals.reduce<number>((m, v) => (v !== null && v !== undefined && v > m ? v : m), 0);
}

/* ------------------------------------------------------------------ ledger -- */

export type LedgerKind = "rendered" | "placeholder" | "dropped" | "note" | "warning" | "override";
export type LedgerArea =
  | "structure"
  | "front-matter"
  | "citation"
  | "math"
  | "figure"
  | "table"
  | "text"
  | "safety"
  | "lint";

export interface SourceLocation {
  /** Nearest heading text, ≤ 60 characters (R8.11.4). */
  nearestHeading: string | null;
  /** 0-based paragraph index within the document body, when known. */
  paraIndex: number | null;
}

export interface LedgerEntry {
  id: number;
  kind: LedgerKind;
  area: LedgerArea;
  /** Machine-readable reason code, e.g. DROP-JOURNAL-ADMIN, MATH-OLE-UNSUPPORTED. */
  reasonCode: string;
  message: string;
  location: SourceLocation;
  confidence: number | null;
  origin: Origin;
}

/** Append-only conversion ledger (P2: every source element is accounted for). */
export class Ledger {
  private entries: LedgerEntry[] = [];
  private seq = 0;

  add(e: Omit<LedgerEntry, "id">): LedgerEntry {
    const entry: LedgerEntry = { ...e, id: ++this.seq };
    this.entries.push(entry);
    return entry;
  }

  get all(): readonly LedgerEntry[] {
    return this.entries;
  }

  count(kind: LedgerKind, area?: LedgerArea): number {
    return this.entries.filter((e) => e.kind === kind && (!area || e.area === area)).length;
  }

  /** R8.11.4: canonical JSON ordering for the report. */
  toJson(): LedgerEntry[] {
    return [...this.entries];
  }
}

/* ------------------------------------------------------------------ people -- */

export interface Person {
  given: string | null;
  particle: string | null;
  family: string | null;
  suffix: string | null;
  /** The name exactly as written — never reordered, corrected or transliterated (P4, R8.3.4). */
  literal: string;
  email: string | null;
  orcid: string | null;
  corresponding: boolean;
  equalContribution: boolean;
  confidence: number;
  origin: Origin;
}

export interface Affiliation {
  organization: string | null;
  addressline: string | null;
  city: string | null;
  postcode: string | null;
  state: string | null;
  country: string | null;
  countryIso: string | null;
  literal: string;
  confidence: number;
  origin: Origin;
}

/* ------------------------------------------------------------- front matter -- */

export type DeclarationKind =
  | "funding"
  | "acknowledgements"
  | "author-contributions"
  | "conflict-of-interest"
  | "ethics"
  | "data-availability"
  | "other-declaration";

export interface ExtraSection {
  heading: string;
  kind: DeclarationKind;
  paragraphs: string[];
}

/** Author → affiliation links (by index into FrontMatter.affiliations). */
export interface FrontMatter {
  title: string | null;
  subtitle: string | null;
  authors: Person[];
  affiliations: Affiliation[];
  authorAffiliations: number[][];
  abstract: string | null;
  keywords: string[];
  articleType: string | null;
  runningTitle: string | null;
  extraSections: ExtraSection[];
  confidence: number;
  origin: Origin;
}

/* ----------------------------------------------------------------- citations -- */

export type CitationFamily =
  | "mendeley-cite"
  | "mendeley-legacy"
  | "zotero"
  | "endnote"
  | "word-source"
  | "typed";

export const CITATION_FAMILIES: readonly CitationFamily[] = [
  "mendeley-cite",
  "mendeley-legacy",
  "zotero",
  "endnote",
  "word-source",
  "typed",
];

export interface CitationOccurrence {
  family: CitationFamily;
  /** The visible text in Word — kept as evidence (R8.4 table). */
  renderedText: string;
  itemIds: string[];
  prefix: string | null;
  locator: string | null;
  label: string | null;
  suffix: string | null;
  authorOnly: boolean;
  suppressAuthor: boolean;
  /** Edited citations get a review row (R8.4.3). */
  edited: boolean;
  paraIndex: number;
  /** Character offset of the citation within its paragraph text. */
  offset: number;
}

export interface RefAuthor {
  literal: string;
  family: string | null;
  given: string | null;
  particle: string | null;
  suffix: string | null;
  sequence: "first" | "additional";
  organization: boolean;
}

/** The bibliographic fields OmniTeX knows how to emit (R8.4.7). */
export interface BibFields {
  type: string | null;
  doi: string | null;
  pmid: string | null;
  arxiv: string | null;
  isbn: string | null;
  title: string | null;
  authors: RefAuthor[];
  year: string | null;
  container: string | null;
  volume: string | null;
  issue: string | null;
  pages: string | null;
  publisher: string | null;
  address: string | null;
  edition: string | null;
  url: string | null;
  urldate: string | null;
  language: string | null;
  howpublished: string | null;
  note: string | null;
}

export function emptyBibFields(): BibFields {
  return {
    type: null,
    doi: null,
    pmid: null,
    arxiv: null,
    isbn: null,
    title: null,
    authors: [],
    year: null,
    container: null,
    volume: null,
    issue: null,
    pages: null,
    publisher: null,
    address: null,
    edition: null,
    url: null,
    urldate: null,
    language: null,
    howpublished: null,
    note: null,
  };
}

export interface RefItem {
  /** Identity id per R8.4.5 (doi, then pmid, arXiv, ISBN, then family+year+title). */
  id: string;
  /** Cite key per R8.4.6, stored in omnitex.lock.json and never re-derived. */
  key: string;
  family: CitationFamily;
  entryType: string;
  fields: BibFields;
  confidence: number;
  origin: Origin;
  editedCitation: boolean;
  /** Non-fatal notes from identity merging (kept richer record, listed alternatives). */
  mergeNotes: string[];
  /** Uncited items (Zotero uncited) go to \nocite after confirmation (R8.4.10). */
  uncited: boolean;
}

/* ------------------------------------------------------------------ blocks -- */

export interface RunText {
  kind: "text";
  text: string;
  bold: boolean;
  italic: boolean;
  mono: boolean;
  /** w:vertAlign superscript/subscript (Phase 1: kept, not flattened). */
  sup?: boolean;
  sub?: boolean;
  /** w:u (val ≠ none). */
  underline?: boolean;
  /** w:smallCaps. */
  smallCaps?: boolean;
  /** w:strike. */
  strike?: boolean;
}
export interface RunMath {
  kind: "math";
  latex: string;
  display: boolean;
  placeholder: boolean;
  source: "omml" | "ole" | "image";
  originalId: string | null;
}
export interface RunCitation {
  kind: "citation";
  occurrenceIndex: number;
}
export interface RunFootnoteRef {
  kind: "footnote-ref";
  noteId: string;
  noteKind: "footnote" | "endnote";
}
export interface RunImage {
  kind: "image";
  figureId: string;
}
export interface RunLink {
  kind: "link";
  text: string;
  url: string;
}
/** REF/PAGEREF fields → cross references (R8.3.7). */
export interface RunCrossRef {
  kind: "cross-ref";
  bookmark: string;
  rendered: string;
  /** fig | tab | eq | other — drives \ref vs \pageref. */
  targetKind: "fig" | "tab" | "eq" | "other";
}
export type Run = RunText | RunMath | RunCitation | RunFootnoteRef | RunImage | RunLink | RunCrossRef;

export interface CaptionInfo {
  kind: "fig" | "tab" | "eq";
  /** The number as typed/SEQ-generated, e.g. "3". */
  number: string | null;
  text: string;
}

export interface ParagraphBlock {
  kind: "para";
  paraIndex: number;
  runs: Run[];
  styleId: string | null;
  outlineLevel: number | null;
  numId: number | null;
  ilvl: number | null;
  /** numbering.xml lookup for numId: true = ordered (decimal/roman/letter),
   *  false = unordered (bullet), null = not a list. Drives enumerate vs
   *  itemize (Phase 2 item 13). */
  listOrdered: boolean | null;
  alignment: string | null;
  bidi: boolean;
  lang: string | null;
  /** Typed numbering like "1." / "1.1" / "I." detected in the text (R8.3.1). */
  typedNumber: string | null;
  /** Set when a caption pattern (Figure X / Table X / Equation X) was detected. */
  caption: CaptionInfo | null;
  bookmarkName: string | null;
  /** Largest run font size in half-points — used for title detection. */
  maxFontHalfPoints: number | null;
}

export interface HeadingBlock {
  kind: "heading";
  paraIndex: number;
  level: number; // 1..6
  text: string;
  numbered: boolean;
  confidence: number;
  origin: Origin;
  /** Promoted from a bold-only paragraph (confidence ≤ 0.6 → review). */
  boldOnly: boolean;
}

export interface FootnoteDef {
  noteId: string;
  noteKind: "footnote" | "endnote";
  runs: Run[];
}

export interface TableCell {
  paragraphs: ParagraphBlock[];
  gridSpan: number;
  vMerge: "restart" | "continue" | null;
  widthTwips: number | null;
}

export interface TableRowBlock {
  cells: TableCell[];
  header: boolean;
}

export interface TableBlock {
  kind: "table";
  tableIndex: number;
  grid: number[];
  rows: TableRowBlock[];
  styleId: string | null;
  /** Caption text recovered from the preceding caption paragraph (R8.7.2). */
  captionText: string | null;
}

export interface FigureInfo {
  figureId: string;
  /** Caption text recovered from the following caption paragraph (R8.6.4). */
  captionText: string | null;
  /** Package path of the media part, when backed by a file we can emit. */
  mediaPath: string | null;
  ext: string;
  widthEmu: number | null;
  heightEmu: number | null;
  alt: string | null;
  bytes: Uint8Array | null;
  placeholder: boolean;
  placeholderReason: string | null;
  /** Deterministic output name, assigned at export (figures/fig-001.png). */
  outputName: string | null;
  crop: { l: number; t: number; r: number; b: number } | null;
  rotation: number | null;
}

export type BodyItem = ParagraphBlock | HeadingBlock | TableBlock;

export function isHeading(b: BodyItem): b is HeadingBlock {
  return b.kind === "heading";
}
export function isPara(b: BodyItem): b is ParagraphBlock {
  return b.kind === "para";
}
export function isTable(b: BodyItem): b is TableBlock {
  return b.kind === "table";
}

/* ---------------------------------------------------------------- manuscript -- */

export interface Manuscript {
  frontMatter: FrontMatter;
  body: BodyItem[];
  footnotes: FootnoteDef[];
  endnotes: FootnoteDef[];
  occurrences: CitationOccurrence[];
  items: RefItem[];
  figures: FigureInfo[];
  journalAdministrativeDropped: string[];
  /** Word-generated bibliography paragraphs kept as text (R8.4.9). */
  keptBibliographyText: string[] | null;
}

/* ---------------------------------------------------------------- preflight -- */

export type Severity = "info" | "watch" | "problem";
export type Forecast = "low" | "medium" | "high";

export interface PreflightFinding {
  id: string;
  severity: Severity;
  count: number;
  /** Up to 5 example locations, each ≤ 60 characters (R8.2.4). */
  examples: string[];
  messageKey: string;
  /** "What OmniTeX will do" — plain language (R8.2.1). */
  willDo: string;
  /** "What you can do in Word first" — plain language (R8.2.1). */
  canDo: string;
}

export interface PreflightReport {
  findings: PreflightFinding[];
  forecast: Forecast;
  /** Top three drivers of the forecast (R8.2.2). */
  drivers: string[];
  target: string | null;
}
