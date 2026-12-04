// Infinite canvas board model
// No fixed WIDTH/HEIGHT bounds — coordinates are unbounded world-space values.

export const MAX_ITEMS = 5000;
export const MAX_TEXT_LENGTH = 12000;
export const MAX_IMAGE_SIZE = 8 * 1024 * 1024; // 8 MB base64 limit
export const DEFAULT_IMAGE_WIDTH = 400;

export type Kind = "note" | "rect" | "para" | "text" | "line" | "stroke" | "image";
export type BrushKind = "pencil" | "marker" | "highlighter";
export interface StrokePoint { x: number; y: number; }
export const MAX_STROKE_POINTS = 1200;
export const BRUSH_STYLES: Record<BrushKind, { width: number; opacity: number; label: string }> = {
  pencil: { width: 2.2, opacity: 1, label: "Карандаш" },
  marker: { width: 6, opacity: 0.82, label: "Маркер" },
  highlighter: { width: 15, opacity: 0.32, label: "Текстовыделитель" }
};

export interface Item {
  id: string;
  type: Kind;
  x: number;
  y: number;
  width: number;
  height: number;
  content: string;
  color: string;
  brush?: BrushKind;
  points?: StrokePoint[];
  /** base64 data-URL for image items */
  src?: string;
  /** original natural width of the image */
  naturalWidth?: number;
  /** original natural height of the image */
  naturalHeight?: number;
}

export const COLORS = ["#e52d3d", "#f5c7c9", "#f6eee6", "#202020", "#ffffff"] as const;
const KINDS = new Set<Kind>(["note", "rect", "para", "text", "line", "stroke", "image"]);

export function createId(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? ("item-" + Date.now() + "-" + Math.random().toString(16).slice(2));
}

export function createItem(type: Exclude<Kind, "stroke" | "image">, x: number, y: number): Item {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new RangeError("Item coordinates must be finite numbers.");
  }

  const sizes: Record<Exclude<Kind, "stroke" | "image">, [number, number, string, string]> = {
    note: [270, 206, "#f6eee6", "Новая заметка\n\nДобавьте мысль или задачу."],
    rect: [330, 178, "#e52d3d", "НОВОЕ НАПРАВЛЕНИЕ"],
    para: [390, 170, "#f5c7c9", "ИДЕЯ / КОНЦЕПЦИЯ"],
    text: [350, 88, "transparent", "Новый заголовок"],
    line: [280, 4, "#e52d3d", ""]
  };
  const [width, height, color, content] = sizes[type];

  return {
    id: createId(),
    type,
    x, y,
    width, height,
    color,
    content
  };
}

/** Create an image item from a loaded ImageBitmap or dimensions */
export function createImageItem(
  x: number,
  y: number,
  width: number,
  height: number,
  src: string,
  naturalWidth: number,
  naturalHeight: number
): Item {
  return {
    id: createId(),
    type: "image",
    x, y,
    width, height,
    content: "",
    color: "transparent",
    src,
    naturalWidth,
    naturalHeight
  };
}

export function createStroke(points: StrokePoint[], color: string, brush: BrushKind): Item | null {
  if (!Array.isArray(points) || points.length < 2 || !["pencil", "marker", "highlighter"].includes(brush)) return null;
  const finite = points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (finite.length < 2) return null;
  const sampled = finite.length <= MAX_STROKE_POINTS
    ? finite
    : Array.from({ length: MAX_STROKE_POINTS }, (_, index) => finite[Math.round(index * (finite.length - 1) / (MAX_STROKE_POINTS - 1))]);
  const minX = Math.min(...sampled.map((p) => p.x));
  const minY = Math.min(...sampled.map((p) => p.y));
  const maxX = Math.max(...sampled.map((p) => p.x));
  const maxY = Math.max(...sampled.map((p) => p.y));
  const safeColor = /^#[0-9a-f]{6}$/i.test(color) ? color : "#202020";
  return {
    id: createId(), type: "stroke", x: minX, y: minY,
    width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY),
    content: "", color: safeColor, brush,
    points: sampled.map((p) => ({ x: p.x - minX, y: p.y - minY }))
  };
}

export function starter(): Item[] {
  return [
    { id: "s1", type: "note", x: 140, y: 190, width: 270, height: 206, color: "#f6eee6", content: "Сначала — главное.\n\nСобрать мысли, найти ясную структуру и оставить только то, что работает." },
    { id: "s2", type: "para", x: 520, y: 138, width: 440, height: 184, color: "#f5c7c9", content: "ВИЗУАЛЬНОЕ МЫШЛЕНИЕ" },
    { id: "s3", type: "rect", x: 1110, y: 222, width: 326, height: 184, color: "#e52d3d", content: "01 / CONCEPT" },
    { id: "s4", type: "text", x: 530, y: 440, width: 520, height: 90, color: "transparent", content: "Форма следует за смыслом." },
    { id: "s5", type: "line", x: 530, y: 578, width: 410, height: 4, color: "#e52d3d", content: "" },
    { id: "s6", type: "rect", x: 1070, y: 642, width: 310, height: 164, color: "#f6eee6", content: "02 / STRUCTURE" }
  ];
}

export function validate(value: unknown): Item[] | null {
  if (!Array.isArray(value) || value.length > MAX_ITEMS) return null;

  const result: Item[] = [];
  const ids = new Set<string>();

  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    const item = entry as Record<string, unknown>;

    if (
      typeof item.id !== "string" ||
      item.id.trim().length === 0 ||
      item.id.length > 128 ||
      ids.has(item.id) ||
      typeof item.type !== "string" ||
      !KINDS.has(item.type as Kind) ||
      ![item.x, item.y, item.width, item.height].every(
        (n) => typeof n === "number" && Number.isFinite(n)
      ) ||
      typeof item.content !== "string" ||
      typeof item.color !== "string"
    ) {
      return null;
    }

    if (item.type === "stroke") {
      const points = item.points;
      if (
        !["pencil", "marker", "highlighter"].includes(String(item.brush)) ||
        !Array.isArray(points) || points.length < 2 || points.length > MAX_STROKE_POINTS ||
        !points.every((point: unknown) => Boolean(point) && typeof point === "object" &&
          typeof (point as Record<string, unknown>).x === "number" && Number.isFinite((point as Record<string, unknown>).x) &&
          typeof (point as Record<string, unknown>).y === "number" && Number.isFinite((point as Record<string, unknown>).y))
      ) return null;
    }

    if (item.type === "image") {
      if (typeof item.src !== "string" || item.src.length === 0) return null;
    }

    ids.add(item.id);
    const minSize = item.type === "stroke" ? 1 : 2;
    const width = Math.max(minSize, item.width as number);
    const height = Math.max(minSize, item.height as number);

    result.push({
      id: item.id,
      type: item.type as Kind,
      x: item.x as number,
      y: item.y as number,
      width, height,
      content: (item.content as string).slice(0, MAX_TEXT_LENGTH),
      color: item.color as string,
      ...(item.type === "stroke" ? {
        brush: item.brush as BrushKind,
        points: (item.points as StrokePoint[]).map((p) => ({ x: p.x, y: p.y }))
      } : {}),
      ...(item.type === "image" ? {
        src: item.src as string,
        naturalWidth: typeof item.naturalWidth === "number" ? item.naturalWidth : undefined,
        naturalHeight: typeof item.naturalHeight === "number" ? item.naturalHeight : undefined
      } : {})
    });
  }

  return result;
}

function escapeXml(value: string): string {
  const replacements: Record<string, string> = {
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
  };
  return value.replace(/[&<>"']/g, (ch) => replacements[ch] ?? ch);
}

export function toSvg(items: Item[]): string {
  const safeItems = validate(items);
  if (!safeItems) throw new TypeError("Cannot export an invalid board.");

  // Compute bounding box for infinite canvas SVG export
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const item of safeItems) {
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
    maxX = Math.max(maxX, item.x + item.width);
    maxY = Math.max(maxY, item.y + item.height);
  }
  if (!isFinite(minX)) { minX = 0; minY = 0; maxX = 1600; maxY = 1040; }
  const pad = 40;
  const vbX = minX - pad, vbY = minY - pad;
  const vbW = maxX - minX + pad * 2, vbH = maxY - minY + pad * 2;

  const body = safeItems.map((item) => {
    if (item.type === "image") {
      return '<image x="' + item.x + '" y="' + item.y + '" width="' + item.width +
        '" height="' + item.height + '" href="' + escapeXml(item.src ?? "") + '"/>';
    }
    const textX = item.type === "para" ? item.x + Math.min(54, item.width * 0.14) : item.x + 22;
    const text = item.content.split("\n").slice(0, 8).map((line, index) =>
      '<text x="' + textX + '" y="' + (item.y + 45 + index * 24) +
      '" font-family="Arial" font-size="17" font-weight="600" fill="' +
      (item.color === "#e52d3d" ? "#fff" : "#222") + '">' +
      escapeXml(line) + "</text>"
    ).join("");

    if (item.type === "stroke") {
      const brush = BRUSH_STYLES[item.brush ?? "pencil"];
      const points = item.points ?? [];
      const path = points.map((point, index) => (index === 0 ? "M " : "L ") +
        (item.x + point.x) + " " + (item.y + point.y)).join(" ");
      return '<path d="' + path + '" fill="none" stroke="' + item.color +
        '" stroke-width="' + brush.width + '" stroke-opacity="' + brush.opacity +
        '" stroke-linecap="round" stroke-linejoin="round"/>';
    }
    if (item.type === "line") {
      return '<line x1="' + item.x + '" y1="' + item.y + '" x2="' +
        (item.x + item.width) + '" y2="' + (item.y + item.height) +
        '" stroke="' + item.color + '" stroke-width="4"/>';
    }
    if (item.type === "para") {
      const inset = Math.min(42, item.width * 0.13);
      return '<polygon points="' + (item.x + inset) + "," + item.y + " " +
        (item.x + item.width) + "," + item.y + " " +
        (item.x + item.width - inset) + "," + (item.y + item.height) + " " +
        item.x + "," + (item.y + item.height) + '" fill="' + item.color + '"/>' + text;
    }
    if (item.type === "text") return text;
    return '<rect x="' + item.x + '" y="' + item.y + '" width="' +
      item.width + '" height="' + item.height + '" fill="' + item.color + '"/>' + text;
  }).join("\n");

  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="' + vbW +
    '" height="' + vbH + '" viewBox="' + vbX + " " + vbY + " " + vbW + " " + vbH +
    '"><rect x="' + vbX + '" y="' + vbY + '" width="' + vbW + '" height="' + vbH + '" fill="#fff"/>' + body + "</svg>";
}

/** Load an image file and return a base64 data URL + natural dimensions */
export async function loadImageFile(file: File): Promise<{ src: string; naturalWidth: number; naturalHeight: number } | null> {
  if (!file.type.startsWith("image/")) return null;
  if (file.size > MAX_IMAGE_SIZE) return null;

  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    // Limit stored resolution to avoid huge base64
    const maxDim = 2048;
    let w = bitmap.width, h = bitmap.height;
    if (w > maxDim || h > maxDim) {
      const scale = maxDim / Math.max(w, h);
      w = Math.round(w * scale);
      h = Math.round(h * scale);
    }
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const src = canvas.toDataURL("image/png");
    return { src, naturalWidth: bitmap.width, naturalHeight: bitmap.height };
  } catch {
    return null;
  }
}
