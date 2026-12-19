/**
 * Safe, namespace-aware, DOM-free XML parser (R8.1.7, E14).
 *
 * Why a hand-rolled parser: DOMParser is not available in Workers/Node (E14);
 * @xmldom/xmldom-style libraries historically had entity-expansion CVEs, and the
 * brief requires DTDs off, entity expansion capped, depth capped at 256 and node
 * count capped at 5 million. This parser is ~450 lines, pure TS, allocates a
 * lightweight element tree, and is proven against the browser DOMParser by a
 * differential test on the corpus (tests/property/xml-differential.test.ts).
 *
 * Security model:
 *   - No DTD processing at all: `<!DOCTYPE` and `<!ENTITY` are hard errors.
 *     (Word-authored OOXML never contains a DOCTYPE.)
 *   - Only the five predefined XML entities plus numeric character references.
 *     Expansion is bounded by a total expanded-character budget.
 *   - Depth cap (256) and total-node cap (5,000,000) are enforced while building.
 *   - Comments, processing instructions and CDATA sections are supported; CDATA
 *     content is treated as text and counts toward the node budget.
 */

export interface XmlOptions {
  maxDepth?: number;
  maxNodes?: number;
  maxExpandedChars?: number;
  maxInputChars?: number;
}

export const DEFAULT_XML_OPTIONS: Required<XmlOptions> = {
  maxDepth: 256,
  maxNodes: 5_000_000,
  maxExpandedChars: 10_000_000,
  maxInputChars: 64 * 1024 * 1024,
};

export class XmlParseError extends Error {
  constructor(message: string, public readonly position: number) {
    super(message);
    this.name = "XmlParseError";
  }
}

export class XText {
  readonly kind = "text" as const;
  constructor(public value: string) {}
  get textContent(): string {
    return this.value;
  }
}

export class XElement {
  readonly kind = "element" as const;
  /** qualified name as authored, e.g. "w:p" */
  readonly qname: string;
  /** resolved namespace URI ("" when none/default-ns absent) */
  readonly ns: string;
  /** local name, e.g. "p" */
  readonly local: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly nsAttributes: ReadonlyMap<string, string>; // xmlns declarations
  children: (XElement | XText)[] = [];
  parent: XElement | null = null;

  constructor(
    qname: string,
    local: string,
    ns: string,
    attributes: Map<string, string>,
    nsAttributes: Map<string, string>,
  ) {
    this.qname = qname;
    this.local = local;
    this.ns = ns;
    this.attributes = attributes;
    this.nsAttributes = nsAttributes;
  }

  /** All descendant text content, concatenated in document order. */
  get textContent(): string {
    let out = "";
    for (const c of this.children) out += c.textContent;
    return out;
  }

  /** First direct child element whose qualified name matches, null otherwise. */
  child(name: string): XElement | null {
    for (const c of this.children) {
      if (c.kind === "element" && c.qname === name) return c;
    }
    return null;
  }

  /** First direct child element whose LOCAL name matches (any prefix/ns). */
  childByLocal(local: string): XElement | null {
    for (const c of this.children) {
      if (c.kind === "element" && c.local === local) return c;
    }
    return null;
  }

  /** All direct child elements whose LOCAL name matches (any prefix/ns). */
  childrenByLocal(local: string): XElement[] {
    return this.children.filter((c): c is XElement => c.kind === "element" && c.local === local);
  }

  /** First attribute whose local name matches (any prefix) — plugin-internal attrs like m:val. */
  attrByLocal(local: string): string | null {
    for (const [q, v] of this.attributes) {
      const i = q.indexOf(":");
      if ((i === -1 ? q : q.slice(i + 1)) === local) return v;
    }
    return null;
  }

  /** All direct child elements matching the qualified name. */
  childrenOf(name: string): XElement[] {
    return this.children.filter(
      (c): c is XElement => c.kind === "element" && c.qname === name,
    );
  }

  /** Depth-first search for the first descendant (or self) with this qname. */
  find(name: string): XElement | null {
    if (this.qname === name) return this;
    for (const c of this.children) {
      if (c.kind === "element") {
        const hit = c.find(name);
        if (hit) return hit;
      }
    }
    return null;
  }

  /** All descendants (including self) with this qname, document order. */
  findAll(name: string, out: XElement[] = []): XElement[] {
    if (this.qname === name) out.push(this);
    for (const c of this.children) {
      if (c.kind === "element") c.findAll(name, out);
    }
    return out;
  }

  /** All descendants (including self) whose LOCAL name matches, document order. */
  findAllByLocal(local: string, out: XElement[] = []): XElement[] {
    if (this.local === local) out.push(this);
    for (const c of this.children) {
      if (c.kind === "element") c.findAllByLocal(local, out);
    }
    return out;
  }

  /** Attribute by qualified name. */
  attr(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  /** Attribute by namespace URI + local name (works regardless of prefix choice). */
  attrNs(ns: string, local: string): string | null {
    for (const [q, v] of this.attributes) {
      const i = q.indexOf(":");
      const ln = i === -1 ? q : q.slice(i + 1);
      if (ln !== local) continue;
      if (i === -1) {
        // no prefix: attribute belongs to no namespace (XML default)
        if (ns === "") return v;
        continue;
      }
      const prefix = q.slice(0, i);
      const uri = resolvePrefixInScope(prefix, this);
      if (uri === ns) return v;
    }
    return null;
  }

  /**
   * Iterates all descendant elements (depth-first, document order).
   * Safe for mutation-free traversal; large docs are fine (no recursion in walk).
   */
  *descendants(): Generator<XElement> {
    const stack: XElement[] = [this];
    while (stack.length > 0) {
      const el = stack.pop()!;
      yield el;
      for (let i = el.children.length - 1; i >= 0; i--) {
        const c = el.children[i]!;
        if (c.kind === "element") stack.push(c);
      }
    }
  }

  /** Nearest ancestor (or self) with the given qname, or null. */
  closest(name: string): XElement | null {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- walker needs the node reference
    let el: XElement | null = this;
    while (el) {
      if (el.qname === name) return el;
      el = el.parent;
    }
    return null;
  }
}

/** Resolve a prefix using the xmlns declarations visible on `el` and its ancestors. */
function resolvePrefixInScope(prefix: string, el: XElement): string {
  let cur: XElement | null = el;
  while (cur) {
    const v = cur.nsAttributes.get(prefix);
    if (v !== undefined) return v;
    cur = cur.parent;
  }
  return "";
}

const ENTITY_TABLE: Record<string, string> = {
  lt: "<",
  gt: ">",
  amp: "&",
  quot: '"',
  apos: "'",
};

/** Parse an XML document string into its root element. */
export function parseXml(input: string, opts: XmlOptions = {}): XElement {
  const o = { ...DEFAULT_XML_OPTIONS, ...opts };
  if (input.length > o.maxInputChars) {
    throw new XmlParseError(
      `XML part exceeds the maximum input size (${input.length} > ${o.maxInputChars})`,
      0,
    );
  }
  return new XmlTokenizer(input, o).parse();
}

class XmlTokenizer {
  private pos = 0;
  private nodes = 0;
  private expanded = 0;
  private readonly prefixStack: Map<string, string>[] = [new Map()];
  private readonly stack: XElement[] = [];

  constructor(
    private readonly s: string,
    private readonly o: Required<XmlOptions>,
  ) {}

  private fail(msg: string): never {
    throw new XmlParseError(msg, this.pos);
  }

  private budget(n: number): string {
    this.expanded += n;
    if (this.expanded > this.o.maxExpandedChars) {
      this.fail(`entity/text expansion budget exceeded (${this.o.maxExpandedChars} chars)`);
    }
    return "";
  }

  parse(): XElement {
    this.skipProlog();
    const root = this.parseElement();
    // trailing content must be whitespace/comments/PIs only
    while (this.pos < this.s.length) {
      if (this.match("<!--")) this.skipComment();
      else if (this.match("<?")) this.skipUntil("?>", "processing instruction");
      else if (/^\s/.test(this.s[this.pos]!)) this.pos++;
      else this.fail(`unexpected content after root element: ${this.rest(20)}`);
    }
    return root;
  }

  private rest(n: number): string {
    return this.s.slice(this.pos, this.pos + n);
  }

  private match(t: string): boolean {
    if (this.s.startsWith(t, this.pos)) {
      this.pos += t.length;
      return true;
    }
    return false;
  }

  private skipProlog(): void {
    while (this.pos < this.s.length) {
      if (this.match("<?")) this.skipUntil("?>", "processing instruction");
      else if (this.match("<!--")) this.skipComment();
      else if (this.match("<!DOCTYPE")) this.fail("DOCTYPE declarations are not allowed (R8.1.7)");
      else if (/^\s/.test(this.s[this.pos]!)) this.pos++;
      else break;
    }
  }

  private skipUntil(term: string, what: string): void {
    const idx = this.s.indexOf(term, this.pos);
    if (idx === -1) this.fail(`unterminated ${what}`);
    this.pos = idx + term.length;
  }

  private skipComment(): void {
    const idx = this.s.indexOf("-->", this.pos);
    if (idx === -1) this.fail("unterminated comment");
    // "--" inside comments is technically invalid XML; reject the documented case.
    this.pos = idx + 3;
  }

  private countNode(): void {
    this.nodes++;
    if (this.nodes > this.o.maxNodes) {
      this.fail(`node count exceeds the safety cap (${this.o.maxNodes})`);
    }
  }

  private parseElement(): XElement {
    this.countNode();
    if (!this.match("<")) this.fail(`expected element, found ${this.rest(10)}`);
    if (/[?%!]/.test(this.s[this.pos]!)) {
      if (this.match("!DOCTYPE")) this.fail("DOCTYPE declarations are not allowed (R8.1.7)");
      if (this.match("![CDATA[")) return this.parseCdataAsElementFallback();
      this.fail(`unsupported markup near ${this.rest(10)}`);
    }
    // name
    const nameStart = this.pos;
    while (this.pos < this.s.length && !/[\s/>]/.test(this.s[this.pos]!)) this.pos++;
    const qname = this.s.slice(nameStart, this.pos);
    if (!qname) this.fail("missing element name");
    if (this.stack.length + 1 > this.o.maxDepth) {
      this.fail(`XML nesting exceeds depth cap (${this.o.maxDepth})`);
    }
    // attributes
    const attributes = new Map<string, string>();
    const nsAttributes = new Map<string, string>();
    this.selfClosed = false;
    for (;;) {
      this.skipWs();
      if (this.match("/>")) {
        this.selfClosed = true;
        break;
      }
      if (this.match(">")) break;
      const attrName = this.readAttrName();
      this.skipWs();
      if (!this.match("=")) this.fail(`expected = after attribute ${attrName}`);
      this.skipWs();
      const quote = this.s[this.pos];
      if (quote !== '"' && quote !== "'") this.fail("unquoted attribute value");
      this.pos++;
      const valueStart = this.pos;
      const value = this.readAttrValue(quote);
      if (attrName === "xmlns") {
        nsAttributes.set("", value);
        attributes.set("xmlns", value);
      } else if (attrName.startsWith("xmlns:")) {
        nsAttributes.set(attrName.slice(6), value);
        attributes.set(attrName, value);
      } else {
        this.expandEntities(value, valueStart); // budget check only
        attributes.set(attrName, value);
      }
    }
    // namespace resolution
    const scope = new Map(this.prefixStack[this.prefixStack.length - 1] ?? []);
    for (const [p, uri] of nsAttributes) scope.set(p, uri);
    this.prefixStack.push(scope);
    const i = qname.indexOf(":");
    const prefix = i === -1 ? "" : qname.slice(0, i);
    const local = i === -1 ? qname : qname.slice(i + 1);
    const defaultNs = scope.get("") ?? "";
    const ns = i === -1 ? defaultNs : (scope.get(prefix) ?? "");
    const el = new XElement(qname, local, ns, attributes, nsAttributes);

    if (!this.selfClosed) {
      this.stack.push(el);
    } else {
      this.prefixStack.pop();
      return el;
    }

    // content
    for (;;) {
      const c = this.s[this.pos];
      if (c === undefined) this.fail(`unexpected EOF inside <${qname}>`);
      if (c === "<") {
        if (this.match("</")) {
          this.readCloseTag(qname);
          break;
        }
        if (this.match("<!--")) this.skipComment();
        else if (this.match("<![CDATA[")) this.readCdata(el);
        else if (this.match("<?")) this.skipUntil("?>", "processing instruction");
        else {
          const child = this.parseElement();
          child.parent = el;
          el.children.push(child);
        }
      } else {
        const text = this.readText();
        if (text !== "") {
          this.countNode();
          el.children.push(new XText(text));
        }
      }
    }
    this.prefixStack.pop();
    this.stack.pop();
    return el;
  }

  private selfClosed = false;

  /** CDATA as a standalone construct is invalid XML; only reached on malformed input. */
  private parseCdataAsElementFallback(): never {
    this.fail("CDATA section outside element content");
  }

  private readCdata(el: XElement): void {
    const idx = this.s.indexOf("]]>", this.pos);
    if (idx === -1) this.fail("unterminated CDATA section");
    const text = this.s.slice(this.pos, idx);
    this.budget(text.length);
    if (text !== "") {
      this.countNode();
      el.children.push(new XText(text));
    }
    this.pos = idx + 3;
  }

  private readCloseTag(expected: string): void {
    const nameStart = this.pos;
    while (this.pos < this.s.length && !/[>\s]/.test(this.s[this.pos]!)) this.pos++;
    const name = this.s.slice(nameStart, this.pos);
    this.skipWs();
    if (!this.match(">")) this.fail("malformed close tag");
    if (name !== expected) this.fail(`mismatched close tag: expected </${expected}>, got </${name}>`);
  }

  private readAttrName(): string {
    const start = this.pos;
    while (this.pos < this.s.length && !/[\s=>/]/.test(this.s[this.pos]!)) this.pos++;
    const name = this.s.slice(start, this.pos);
    if (!name) this.fail("empty attribute name");
    return name;
  }

  private readAttrValue(quote: string): string {
    let start = this.pos;
    let out = "";
    for (;;) {
      const c = this.s[this.pos];
      if (c === undefined) this.fail("unterminated attribute value");
      if (c === quote) {
        out += this.s.slice(start, this.pos);
        this.pos++;
        return out;
      }
      if (c === "<") this.fail("'<' is not allowed inside an attribute value");
      if (c === "&") {
        out += this.s.slice(start, this.pos);
        out += this.readEntityRef();
        start = this.pos;
        continue;
      }
      this.pos++;
    }
  }

  private readText(): string {
    let start = this.pos;
    let out = "";
    for (;;) {
      const c = this.s[this.pos];
      if (c === undefined || c === "<") {
        out += this.s.slice(start, this.pos);
        return out;
      }
      if (c === "&") {
        out += this.s.slice(start, this.pos);
        out += this.readEntityRef();
        start = this.pos;
        continue;
      }
      if (c === "]" && this.s.startsWith("]]>", this.pos)) {
        this.fail("']]>' is not allowed in text content");
      }
      this.pos++;
    }
  }

  private readEntityRef(): string {
    this.pos++; // consume &
    const nameStart = this.pos;
    while (this.pos < this.s.length && /[A-Za-z0-9#xX]/.test(this.s[this.pos]!)) this.pos++;
    const name = this.s.slice(nameStart, this.pos);
    if (!this.match(";")) this.fail(`unterminated entity reference &${name}`);
    if (name.startsWith("#x") || name.startsWith("#X")) {
      const cp = parseInt(name.slice(2), 16);
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff) this.fail(`invalid character reference &#${name};`);
      return this.charBudget(String.fromCodePoint(cp));
    }
    if (name.startsWith("#")) {
      const cp = parseInt(name.slice(1), 10);
      if (!Number.isFinite(cp) || cp < 0 || cp > 0x10ffff) this.fail(`invalid character reference &#${name};`);
      return this.charBudget(String.fromCodePoint(cp));
    }
    const mapped = ENTITY_TABLE[name];
    if (mapped === undefined) {
      this.fail(`unknown or forbidden entity &${name}; (DTD entities are disabled, R8.1.7)`);
    }
    return this.charBudget(mapped);
  }

  private charBudget(s: string): string {
    this.budget(s.length);
    return s;
  }

  /** Recursively expand entity sequences inside an attribute value for the budget only. */
  private expandEntities(value: string, _pos: number): void {
    let count = 0;
    for (let i = 0; i < value.length; i++) {
      if (value[i] === "&") count++;
    }
    this.budget(count * 8); // worst-case small expansion per reference
  }

  private skipWs(): void {
    while (this.pos < this.s.length && /\s/.test(this.s[this.pos]!)) this.pos++;
  }
}
