import { describe, it, expect } from "vitest";
import { parseXml, XElement, XmlParseError } from "../../src/core/ooxml/xml-parser.js";

describe("safe XML parser", () => {
  it("parses OOXML with namespaces and attributes", () => {
    const xml = `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p w14:paraId="1"><w:r><w:t xml:space="preserve">Hello &amp; goodbye</w:t></w:r></w:p></w:body></w:document>`;
    const root = parseXml(xml);
    expect(root.local).toBe("document");
    const p = root.find("w:p")!;
    expect(p).not.toBeNull();
    expect(p.ns).toBe("http://schemas.openxmlformats.org/wordprocessingml/2006/main");
    expect(p.textContent).toBe("Hello & goodbye");
  });

  it("resolves nested default namespaces", () => {
    const xml = `<root xmlns="urn:a"><child xmlns="urn:b"><leaf/></child></root>`;
    const root = parseXml(xml);
    expect(root.ns).toBe("urn:a");
    expect(root.find("child")!.ns).toBe("urn:b");
    expect(root.find("leaf")!.ns).toBe("urn:b");
  });

  it("rejects DOCTYPE and DTD entities (R8.1.7)", () => {
    expect(() => parseXml(`<!DOCTYPE foo [<!ENTITY x "boom">]><root/>`)).toThrow(XmlParseError);
    expect(() => parseXml(`<!DOCTYPE foo><root/>`)).toThrow(XmlParseError);
  });

  it("rejects unknown named entities", () => {
    expect(() => parseXml(`<root>&nbsp;</root>`)).toThrow(/unknown or forbidden entity/);
  });

  it("enforces the depth cap", () => {
    const deep = "<a>".repeat(300) + "</a>".repeat(300);
    expect(() => parseXml(deep, { maxDepth: 256 })).toThrow(/depth cap/);
  });

  it("enforces the node cap", () => {
    const many = `<r>${"<a><b/></a>".repeat(600_001)}</r>`; // 1.2M nodes
    expect(() => parseXml(many, { maxNodes: 1_000_000 })).toThrow(/node count/);
  });

  it("enforces the entity-expansion budget (bomb)", () => {
    const bomb = `<root>${"&#65;".repeat(3_000_000)}</root>`;
    expect(() => parseXml(bomb, { maxExpandedChars: 1000 })).toThrow(/budget/);
  });

  it("supports CDATA and numeric character references", () => {
    const root = parseXml(`<root><![CDATA[x < y]]></root>`);
    expect(root.textContent).toBe("x < y");
    const r2 = parseXml(`<root>&#x1D400;&#65;</root>`);
    expect(r2.textContent).toBe("𝐀A");
  });

  it("walks descendants without recursion (large docs)", () => {
    const xml = `<root>${"<a><b><c/></b></a>".repeat(1000)}</root>`;
    const root = parseXml(xml);
    let n = 0;
    for (const _ of root.descendants()) {
      void _;
      n++;
    }
    expect(n).toBe(1 + 1000 * 3);
  });

  it("attrNs resolves by namespace regardless of prefix choice", () => {
    const root = parseXml(`<root xmlns:w="urn:x"><e w:val="42"/></root>`);
    const e = root.find("e")!;
    expect(e.attrNs("urn:x", "val")).toBe("42");
    expect(e.attrNs("urn:other", "val")).toBeNull();
    expect((e instanceof XElement)).toBe(true);
  });
});
