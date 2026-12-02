import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../src/lib/markdown";
import {
  COLORS, HEIGHT, MAX_ITEMS, MAX_TEXT_LENGTH, WIDTH,
  createItem, starter, toSvg, validate, type Item
} from "../src/lib/board";

describe("board model", () => {
  it("creates the expected starter board with unique ids", () => {
    const board = starter();
    expect(board).toHaveLength(6);
    expect(new Set(board.map((item) => item.id)).size).toBe(6);
    expect(board.map((item) => item.type)).toEqual(["note", "para", "rect", "text", "line", "rect"]);
  });

  it("creates every tool type inside the canvas bounds", () => {
    const types = ["note", "rect", "para", "text", "line"] as const;
    for (const type of types) {
      const item = createItem(type, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
      expect(item.x).toBeGreaterThanOrEqual(0);
      expect(item.y).toBeGreaterThanOrEqual(0);
      expect(item.x + item.width).toBeLessThanOrEqual(WIDTH);
      expect(item.y + item.height).toBeLessThanOrEqual(HEIGHT);
    }
  });

  it("clamps negative placement and rejects non-finite coordinates", () => {
    const item = createItem("rect", -50, -20);
    expect(item.x).toBe(0);
    expect(item.y).toBe(0);
    expect(() => createItem("note", Number.NaN, 10)).toThrow(RangeError);
    expect(() => createItem("note", 10, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it("rejects invalid collections, malformed items and duplicate ids", () => {
    expect(validate(null)).toBeNull();
    expect(validate({})).toBeNull();
    expect(validate([null])).toBeNull();
    expect(validate([{ id: "x", type: "unknown" }])).toBeNull();
    const duplicate = { ...starter()[0], id: "same" };
    expect(validate([duplicate, { ...duplicate }])).toBeNull();
    expect(validate(Array.from({ length: MAX_ITEMS + 1 }, (_, index) => ({ ...starter()[0], id: String(index) })))).toBeNull();
  });

  it("keeps imported rectangles fully inside the canvas", () => {
    const source = [{
      ...starter()[0],
      x: 1590, y: 1030, width: 500, height: 500
    }];
    const [item] = validate(source)!;
    expect(item.width).toBe(500);
    expect(item.height).toBe(500);
    expect(item.x + item.width).toBe(WIDTH);
    expect(item.y + item.height).toBe(HEIGHT);
  });

  it("normalizes unsafe colors and limits imported text length", () => {
    const source = [{
      ...starter()[0],
      color: 'red" onload="alert(1)',
      content: "x".repeat(MAX_TEXT_LENGTH + 10)
    }];
    const [item] = validate(source)!;
    expect(item.color).toBe("#f6eee6");
    expect(item.content).toHaveLength(MAX_TEXT_LENGTH);
    expect(COLORS).toContain("#e52d3d");
  });

  it("exports valid SVG for every shape and escapes user text", () => {
    const input: Item[] = [
      ...starter(),
      { ...starter()[0], id: "injection", content: '<script>alert("x")</script> & "quoted"' }
    ];
    const svg = toSvg(input);
    expect(svg).toContain("<svg");
    expect(svg).toContain("<rect");
    expect(svg).toContain("<polygon");
    expect(svg).toContain("<line");
    expect(svg).toContain("&lt;script&gt;");
    expect(svg).toContain("&amp;");
    expect(svg).toContain("&quot;quoted&quot;");
    expect(svg).not.toContain("<script>");
  });

  it("refuses to export malformed board records", () => {
    expect(() => toSvg([{ ...starter()[0], x: Number.NaN } as Item])).toThrow(TypeError);
  });
});


describe("Markdown renderer", () => {
  it("renders headings, emphasis, lists and fenced code", () => {
    const html = renderMarkdown("# Title\n\nA **bold** word and *italic*.\n\n- First\n- Second\n\n\x60\x60\x60ts\nconst x = 1 < 2;\n\x60\x60\x60");
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<ul>");
    expect(html).toContain("<li>Second</li>");
    expect(renderMarkdown("[[Projects/Plan|Project plan]]")).toContain('href="vault:Projects/Plan"');
    expect(html).toContain("const x = 1 &lt; 2;");
  });

  it("escapes raw HTML and blocks dangerous link protocols", () => {
    const html = renderMarkdown('<script>alert("x")</script> [bad](javascript:alert(1)) [safe](https://example.com)');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('href="https://example.com"');
  });
});
