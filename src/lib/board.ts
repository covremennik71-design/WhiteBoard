export const WIDTH = 1600;
export const HEIGHT = 1040;
export const MAX_ITEMS = 2000;
export const MAX_TEXT_LENGTH = 12000;

export type Kind = "note" | "rect" | "para" | "text" | "line";
export interface Item {
  id: string;
  type: Kind;
  x: number;
  y: number;
  width: number;
  height: number;
  content: string;
  color: string;
}

export const COLORS = ["#e52d3d", "#f5c7c9", "#f6eee6", "#202020", "#ffffff"] as const;
const KINDS = new Set<Kind>(["note", "rect", "para", "text", "line"]);

export function createId(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? ("item-" + Date.now() + "-" + Math.random().toString(16).slice(2));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function createItem(type: Kind, x: number, y: number): Item {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new RangeError("Item coordinates must be finite numbers.");
  }

  const sizes: Record<Kind, [number, number, string, string]> = {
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
    x: clamp(x, 0, WIDTH - width),
    y: clamp(y, 0, HEIGHT - height),
    width,
    height,
    color,
    content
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
        (number) => typeof number === "number" && Number.isFinite(number)
      ) ||
      typeof item.content !== "string" ||
      typeof item.color !== "string"
    ) {
      return null;
    }

    ids.add(item.id);
    const width = clamp(item.width as number, 2, WIDTH);
    const height = clamp(item.height as number, 2, HEIGHT);
    const x = clamp(item.x as number, 0, WIDTH - width);
    const y = clamp(item.y as number, 0, HEIGHT - height);
    const color = /^#[0-9a-f]{6}$/i.test(item.color) || item.color === "transparent"
      ? item.color
      : "#f6eee6";

    result.push({
      id: item.id,
      type: item.type as Kind,
      x, y, width, height,
      content: item.content.slice(0, MAX_TEXT_LENGTH),
      color
    });
  }

  return result;
}

function escapeXml(value: string): string {
  const replacements: Record<string, string> = {
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
  };
  return value.replace(/[&<>"']/g, (character) => replacements[character] ?? character);
}

export function toSvg(items: Item[]): string {
  const safeItems = validate(items);
  if (!safeItems) throw new TypeError("Cannot export an invalid board.");

  const body = safeItems.map((item) => {
    const textX = item.type === "para" ? item.x + Math.min(54, item.width * 0.14) : item.x + 22;
    const text = item.content.split("\n").slice(0, 8).map((line, index) =>
      '<text x="' + textX + '" y="' + (item.y + 45 + index * 24) +
      '" font-family="Arial" font-size="17" font-weight="600" fill="' +
      (item.color === "#e52d3d" ? "#fff" : "#222") + '">' +
      escapeXml(line) + "</text>"
    ).join("");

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
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + WIDTH +
    '" height="' + HEIGHT + '" viewBox="0 0 ' + WIDTH + " " + HEIGHT +
    '"><rect width="100%" height="100%" fill="#fff"/>' + body + "</svg>";
}
