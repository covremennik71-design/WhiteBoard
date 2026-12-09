import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../src/lib/markdown";
import {
  COLORS, HEIGHT, MAX_ITEMS, MAX_TEXT_LENGTH, MAX_STROKE_POINTS, WIDTH,
  BRUSH_STYLES, createImageItem, createItem, createSticker, createStroke, eraseStrokes, starter, toSvg, validate, type Item
} from "../src/lib/board";

describe("board model", () => {
  it("creates the expected starter board with unique ids", () => {
    const board = starter();
    expect(board).toHaveLength(6);
    expect(new Set(board.map((item) => item.id)).size).toBe(6);
    expect(board.map((item) => item.type)).toEqual(["note", "para", "rect", "text", "line", "rect"]);
  });

  it("creates every tool type inside the canvas bounds", () => {
    const types = ["note", "rect", "para", "square", "trapezoid", "hexagon", "octagon", "text", "line"] as const;
    for (const type of types) {
      const item = createItem(type, Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
      expect(item.x).toBeGreaterThanOrEqual(0);
      expect(item.y).toBeGreaterThanOrEqual(0);
      expect(item.x + item.width).toBeLessThanOrEqual(WIDTH);
      expect(item.y + item.height).toBeLessThanOrEqual(HEIGHT);
    }
  });

  it("creates and validates all available geometric shapes", () => {
    const types = ["rect", "square", "para", "trapezoid", "hexagon", "octagon"] as const;
    for (const type of types) {
      const item = createItem(type, 120, 140);
      expect(item.type).toBe(type);
      expect(validate([item])).toEqual([item]);
    }
    const svg = toSvg(types.map((type, index) => ({ ...createItem(type, 40 + index * 180, 80), id: "shape-" + type })));
    expect((svg.match(/<polygon/g) ?? []).length).toBe(4);
    expect(svg).toContain('fill="#e52d3d"');
  });

  it("creates a bounded, serializable freehand stroke with brush settings", () => {
    const stroke = createStroke([
      { x: 100, y: 80 }, { x: 120, y: 95 }, { x: 145, y: 110 }
    ], "#e52d3d", "marker")!;
    expect(stroke.type).toBe("stroke");
    expect(stroke.brush).toBe("marker");
    expect(stroke.strokeWidth).toBe(BRUSH_STYLES.marker.width);
    expect(stroke.color).toBe("#e52d3d");
    expect(stroke.x).toBe(100);
    expect(stroke.y).toBe(80);
    expect(stroke.points).toEqual([{ x: 0, y: 0 }, { x: 20, y: 15 }, { x: 45, y: 30 }]);
    expect(validate([stroke])).toEqual([stroke]);
    expect(BRUSH_STYLES.highlighter.width).toBeGreaterThan(BRUSH_STYLES.pencil.width);
    expect(toSvg([stroke])).toContain('stroke-width="6"');
    const custom=createStroke([{x:10,y:10},{x:50,y:20}],"#202020","pencil",18)!;
    expect(custom.strokeWidth).toBe(18);expect(toSvg([custom])).toContain('stroke-width="18"');
    expect(validate([{...custom,strokeWidth:1000}])?.[0].strokeWidth).toBe(64);
  });

  it("erases only the contacted segment and preserves the remaining fragments",()=>{
    const stroke=createStroke([{x:10,y:50},{x:90,y:50}],"#202020","pencil",4)!;
    const untouched=createStroke([{x:10,y:100},{x:90,y:100}],"#e52d3d","marker")!;
    const result=eraseStrokes([stroke,untouched],[{x:50,y:20},{x:50,y:80}],5);
    expect(result.changed).toBe(true);expect(result.items).toHaveLength(3);
    expect(result.items[0].x+result.items[0].width).toBeLessThan(50);
    expect(result.items[1].x).toBeGreaterThan(50);expect(result.items[2]).toEqual(untouched);
    expect(result.items[0].strokeWidth).toBe(4);
  });

  it("does not alter strokes outside the eraser path",()=>{
    const stroke=createStroke([{x:10,y:50},{x:90,y:50}],"#202020","pencil")!;
    const result=eraseStrokes([stroke],[{x:50,y:300}],8);
    expect(result.changed).toBe(false);expect(result.items[0]).toBe(stroke);
  });

  it("limits stroke points and rejects malformed drawing data", () => {
    const many = Array.from({ length: MAX_STROKE_POINTS + 100 }, (_, index) => ({ x: index, y: index / 2 }));
    const stroke = createStroke(many, "#202020", "pencil")!;
    expect(stroke.points).toHaveLength(MAX_STROKE_POINTS);
    expect(validate([{ ...stroke, brush: "airbrush" }])).toBeNull();
    expect(validate([{ ...stroke, points: [{ x: Number.POSITIVE_INFINITY, y: 0 }, { x: 1, y: 1 }] }])).toBeNull();
    expect(createStroke([{ x: 4, y: 4 }], "#202020", "pencil")).toBeNull();
  });

  it("creates and validates a document sticker reference",()=>{
    const sticker=createSticker("Research/Plan.md","markdown","Plan.md",120,140);
    expect(sticker.type).toBe("sticker");
    expect(sticker.filePath).toBe("Research/Plan.md");
    expect(sticker.fileKind).toBe("markdown");
    expect(validate([sticker])).toEqual([sticker]);
    expect(()=>createSticker("../outside.md","markdown","Outside",0,0)).toThrow();
    expect(validate([{...sticker,filePath:"../outside.md"}])).toBeNull();
  });

  it("creates and validates an embedded image object",()=>{
    const image=createImageItem("data:image/png;base64,iVBORw0KGgo=",100,90,1200,800,"photo.png");
    expect(image.type).toBe("image");expect(image.width).toBeLessThanOrEqual(560);expect(image.height).toBeLessThanOrEqual(420);
    expect(validate([image])).toEqual([image]);expect(toSvg([image])).toContain('<image x="');
    expect(validate([{...image,imageData:"javascript:alert(1)"}])).toBeNull();
    const stored=createImageItem("asset-image_01",40,30,320,200,"stored.png");
    expect(stored.imageId).toBe("asset-image_01");
    expect(validate([stored])).toEqual([stored]);
    expect(JSON.stringify(stored)).not.toContain("data:image");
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
    const drawing = createStroke([{ x: 20, y: 20 }, { x: 40, y: 35 }], "#6f94d4", "highlighter")!;
    expect(toSvg([drawing])).toContain('stroke-opacity="0.32"');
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

  it("renders tables, nested lists, task lists and Setext headings", () => {
    const html = renderMarkdown([
      "Title", "=====", "",
      "| Name | Value |", "| :--- | ---: |", "| **Alpha** | 10 |", "",
      "- Parent", "  - Child", "    - Grandchild", "",
      "- [x] Done", "- [ ] Pending"
    ].join("\n"));
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<table>");
    expect(html).toContain("<th");
    expect(html).toContain("<strong>Alpha</strong>");
    expect(html).toContain("<ul>");
    expect(html).toContain("Grandchild");
    expect(html).toContain('<input type="checkbox" disabled checked>');
    expect(html).toContain('<input type="checkbox" disabled>');
  });

  it("supports inline code, underscore emphasis, strikethrough and safe images", () => {
    const html = renderMarkdown("`const x = 1` __bold__ _italic_ ~~gone~~ ![diagram](https://example.com/image.png)");
    expect(html).toContain("<code>const x = 1</code>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<del>gone</del>");
    expect(html).toContain('<img src="https://example.com/image.png"');
    expect(renderMarkdown("![bad](javascript:alert(1))")).not.toContain("<img");
  });

  it("escapes raw HTML and blocks dangerous link protocols", () => {
    const html = renderMarkdown('<script>alert("x")</script> [bad](javascript:alert(1)) [safe](https://example.com)');
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('href="https://example.com"');
  });
});
