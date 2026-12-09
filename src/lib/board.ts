export const WIDTH = 1600;
export const HEIGHT = 1040;
export const MAX_ITEMS = 2000;
export const MAX_TEXT_LENGTH = 12000;

export type StickerFileKind = "markdown" | "text" | "image" | "pdf";
export type Kind = "note" | "rect" | "para" | "square" | "trapezoid" | "hexagon" | "octagon" | "text" | "line" | "stroke" | "image" | "sticker";
export type BrushKind = "pencil" | "marker" | "highlighter";
export interface StrokePoint { x: number; y: number; }
export const MAX_STROKE_POINTS = 1200;
export const MIN_STROKE_WIDTH = 0.5;
export const MAX_STROKE_WIDTH = 64;
export const MAX_IMAGE_DATA_LENGTH = 1_200_000;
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
  strokeWidth?: number;
  points?: StrokePoint[];
  imageId?: string;
  imageData?: string;
  filePath?: string;
  fileKind?: StickerFileKind;
}

export const COLORS = ["#e52d3d", "#f5c7c9", "#f6eee6", "#202020", "#ffffff"] as const;
const KINDS = new Set<Kind>(["note", "rect", "para", "square", "trapezoid", "hexagon", "octagon", "text", "line", "stroke", "image", "sticker"]);

export function createId(): string {
  return globalThis.crypto?.randomUUID?.()
    ?? ("item-" + Date.now() + "-" + Math.random().toString(16).slice(2));
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export type CanvasItemKind = Exclude<Kind, "stroke" | "image" | "sticker">;

export function createItem(type: CanvasItemKind, x: number, y: number): Item {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new RangeError("Item coordinates must be finite numbers.");
  }

  const sizes: Record<CanvasItemKind, [number, number, string, string]> = {
    note: [270, 206, "#f6eee6", "Новая заметка\n\nДобавьте мысль или задачу."],
    rect: [330, 178, "#e52d3d", "ПРЯМОУГОЛЬНИК"],
    para: [390, 170, "#f5c7c9", "ПАРАЛЛЕЛОГРАММ"],
    square: [210, 210, "#f6eee6", "КВАДРАТ"],
    trapezoid: [300, 190, "#f5c7c9", "ТРАПЕЦИЯ"],
    hexagon: [220, 200, "#e52d3d", "ШЕСТИУГОЛЬНИК"],
    octagon: [220, 200, "#f6eee6", "ВОСЬМИУГОЛЬНИК"],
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

export function createStroke(points: StrokePoint[], color: string, brush: BrushKind, strokeWidth?: number): Item | null {
  if (!Array.isArray(points) || points.length < 2 || !["pencil", "marker", "highlighter"].includes(brush)) return null;
  const finite = points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  if (finite.length < 2) return null;
  const sampled = finite.length <= MAX_STROKE_POINTS
    ? finite
    : Array.from({ length: MAX_STROKE_POINTS }, (_, index) => finite[Math.round(index * (finite.length - 1) / (MAX_STROKE_POINTS - 1))]);
  const bounded = sampled.map((point) => ({ x: clamp(point.x, 0, WIDTH), y: clamp(point.y, 0, HEIGHT) }));
  const minX = Math.min(...bounded.map((point) => point.x));
  const minY = Math.min(...bounded.map((point) => point.y));
  const maxX = Math.max(...bounded.map((point) => point.x));
  const maxY = Math.max(...bounded.map((point) => point.y));
  const safeColor = /^#[0-9a-f]{6}$/i.test(color) ? color : "#202020";
  const safeWidth = Number.isFinite(strokeWidth) ? clamp(strokeWidth as number, MIN_STROKE_WIDTH, MAX_STROKE_WIDTH) : BRUSH_STYLES[brush].width;
  return {
    id: createId(), type: "stroke", x: minX, y: minY,
    width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY),
    content: "", color: safeColor, brush, strokeWidth: safeWidth,
    points: bounded.map((point) => ({ x: point.x - minX, y: point.y - minY }))
  };
}

export function createImageItem(source: string, x: number, y: number, width: number, height: number, name = "Изображение"): Item {
  const isEmbeddedData = /^data:image\/(?:png|jpeg|webp|gif|bmp);base64,[a-z0-9+/=]+$/i.test(source)
    && source.length <= MAX_IMAGE_DATA_LENGTH;
  const isAssetId = /^[a-z0-9_-]{1,128}$/i.test(source);
  if (!isEmbeddedData && !isAssetId) throw new TypeError("Image reference is invalid.");
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) throw new RangeError("Image geometry must be finite and positive.");
  const factor = Math.min(1, 560 / width, 420 / height), safeWidth = width * factor, safeHeight = height * factor;
  return {
    id: createId(), type: "image",
    x: clamp(x, 0, WIDTH - safeWidth), y: clamp(y, 0, HEIGHT - safeHeight),
    width: safeWidth, height: safeHeight, content: name.slice(0, 240), color: "#ffffff",
    ...(isEmbeddedData ? { imageData: source } : { imageId: source })
  };
}

export function createSticker(filePath: string, fileKind: StickerFileKind, title: string, x: number, y: number): Item {
  const safePath = filePath.trim().replace(/\\/g, "/");
  const validPath = safePath.length > 0 && safePath.length <= 1024 &&
    !safePath.startsWith("/") && !/[\u0000-\u001f]/.test(safePath) &&
    !safePath.split("/").some((part) => !part || part === "." || part === "..");
  if (!validPath) throw new TypeError("Sticker file path is invalid.");
  if (!["markdown", "text", "image", "pdf"].includes(fileKind)) throw new TypeError("Sticker file kind is invalid.");
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError("Sticker coordinates must be finite numbers.");
  const width = 258, height = 126;
  return {
    id: createId(), type: "sticker",
    x: clamp(x, 0, WIDTH - width), y: clamp(y, 0, HEIGHT - height),
    width, height, color: "#f6eee6", content: title.slice(0, 240),
    filePath: safePath, fileKind
  };
}

function distanceToSegment(point: StrokePoint, start: StrokePoint, end: StrokePoint): number {
  const dx=end.x-start.x, dy=end.y-start.y, len2=dx*dx+dy*dy;
  if(len2===0) return Math.hypot(point.x-start.x, point.y-start.y);
  const t=clamp(((point.x-start.x)*dx+(point.y-start.y)*dy)/len2,0,1);
  return Math.hypot(point.x-(start.x+t*dx),point.y-(start.y+t*dy));
}
function distanceToPolyline(point: StrokePoint, line: StrokePoint[]): number {
  if(line.length===1) return Math.hypot(point.x-line[0].x,point.y-line[0].y);
  let nearest=Number.POSITIVE_INFINITY;
  for(let i=0;i<line.length-1;i++) nearest=Math.min(nearest,distanceToSegment(point,line[i],line[i+1]));
  return nearest;
}
/** Erases only the portions of freehand strokes touched by the eraser path. */
export function eraseStrokes(items: Item[], eraserPath: StrokePoint[], eraserRadius: number): { items: Item[]; changed: boolean } {
  if(!eraserPath.length || !Number.isFinite(eraserRadius) || eraserRadius<=0) return {items,changed:false};
  const next: Item[]=[]; let changed=false;
  for(const item of items){
    if(item.type!=="stroke" || !item.points || item.points.length<2){next.push(item);continue;}
    const brush=item.brush??"pencil", width=item.strokeWidth??BRUSH_STYLES[brush].width, threshold=eraserRadius+width/2;
    const points=item.points.map(p=>({x:item.x+p.x,y:item.y+p.y}));
    const fragments: StrokePoint[][]=[]; let current: StrokePoint[]=[]; let touched=false;
    for(let segment=0;segment<points.length-1;segment++){
      const a=points[segment],z=points[segment+1],length=Math.hypot(z.x-a.x,z.y-a.y);
      const spacing=Math.max(1,Math.min(6,threshold*.35)),steps=Math.max(1,Math.ceil(length/spacing));
      for(let step=segment===0?0:1;step<=steps;step++){
        const t=step/steps,p={x:a.x+(z.x-a.x)*t,y:a.y+(z.y-a.y)*t};
        if(distanceToPolyline(p,eraserPath)<=threshold){touched=true;if(current.length>=2)fragments.push(current);current=[];}
        else if(!current.length || Math.hypot(p.x-current[current.length-1].x,p.y-current[current.length-1].y)>.01) current.push(p);
      }
    }
    if(!touched){next.push(item);continue;}
    changed=true;if(current.length>=2)fragments.push(current);
    for(let i=0;i<fragments.length;i++){const part=createStroke(fragments[i],item.color,brush,width);if(part){if(i===0)part.id=item.id;next.push(part);}}
  }
  return {items:changed?next:items,changed};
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

    if (item.type === "image") {
      const validData = typeof item.imageData === "string" && item.imageData.length <= MAX_IMAGE_DATA_LENGTH && /^data:image\/(?:png|jpeg|webp|gif|bmp);base64,[a-z0-9+/=]+$/i.test(item.imageData);
      const validId = typeof item.imageId === "string" && /^[a-z0-9_-]{1,128}$/i.test(item.imageId);
      if (!validData && !validId) return null;
    }

    if (item.type === "sticker") {
      const path = item.filePath;
      const validPath = typeof path === "string" && path.length > 0 && path.length <= 1024 &&
        !path.startsWith("/") && !/[\u0000-\u001f]/.test(path) &&
        !path.split("/").some((part) => !part || part === "." || part === "..");
      if (!validPath || !["markdown", "text", "image", "pdf"].includes(String(item.fileKind))) return null;
    }

    if (item.type === "stroke") {
      if (item.strokeWidth !== undefined && (typeof item.strokeWidth !== "number" || !Number.isFinite(item.strokeWidth))) return null;
      const points = item.points;
      if (
        !["pencil", "marker", "highlighter"].includes(String(item.brush)) ||
        !Array.isArray(points) || points.length < 2 || points.length > MAX_STROKE_POINTS ||
        !points.every((point: unknown) => Boolean(point) && typeof point === "object" &&
          typeof (point as Record<string, unknown>).x === "number" && Number.isFinite((point as Record<string, unknown>).x) &&
          typeof (point as Record<string, unknown>).y === "number" && Number.isFinite((point as Record<string, unknown>).y) &&
          (point as Record<string, number>).x >= 0 && (point as Record<string, number>).x <= (item.width as number) &&
          (point as Record<string, number>).y >= 0 && (point as Record<string, number>).y <= (item.height as number))
      ) return null;
    }

    ids.add(item.id);
    const minSize = item.type === "stroke" ? 1 : 2;
    const width = clamp(item.width as number, minSize, WIDTH);
    const height = clamp(item.height as number, minSize, HEIGHT);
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
      color,
      ...(item.type === "stroke" ? {
        brush: item.brush as BrushKind,
        points: (item.points as StrokePoint[]).map((point) => ({ x: point.x, y: point.y })),
        ...(typeof item.strokeWidth === "number" ? { strokeWidth: clamp(item.strokeWidth, MIN_STROKE_WIDTH, MAX_STROKE_WIDTH) } : {})
      } : {}),
      ...(item.type === "image" ? { ...(typeof item.imageId === "string" ? { imageId: item.imageId } : {}), ...(typeof item.imageData === "string" ? { imageData: item.imageData } : {}) } : {}),
      ...(item.type === "sticker" ? { filePath: item.filePath as string, fileKind: item.fileKind as StickerFileKind } : {})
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

    if (item.type === "stroke") {
      const brush = BRUSH_STYLES[item.brush ?? "pencil"];
      const strokeWidth = item.strokeWidth ?? brush.width;
      const points = item.points ?? [];
      const path = points.map((point, index) => (index === 0 ? "M " : "L ") +
        (item.x + point.x) + " " + (item.y + point.y)).join(" ");
      return '<path d="' + path + '" fill="none" stroke="' + item.color +
        '" stroke-width="' + strokeWidth + '" stroke-opacity="' + brush.opacity +
        '" stroke-linecap="round" stroke-linejoin="round"/>';
    }
    if (item.type === "image") return item.imageData
      ? '<image x="' + item.x + '" y="' + item.y + '" width="' + item.width + '" height="' + item.height + '" href="' + escapeXml(item.imageData) + '" preserveAspectRatio="xMidYMid meet"/>'
      : '<rect x="' + item.x + '" y="' + item.y + '" width="' + item.width + '" height="' + item.height + '" fill="#f3f1ed"/>';
    if (item.type === "line") {
      return '<line x1="' + item.x + '" y1="' + item.y + '" x2="' +
        (item.x + item.width) + '" y2="' + (item.y + item.height) +
        '" stroke="' + item.color + '" stroke-width="4"/>';
    }
    if (["para", "trapezoid", "hexagon", "octagon"].includes(item.type)) {
      let points: Array<[number, number]>;
      if (item.type === "para") {
        const inset = Math.min(42, item.width * 0.13);
        points = [[item.x + inset, item.y], [item.x + item.width, item.y], [item.x + item.width - inset, item.y + item.height], [item.x, item.y + item.height]];
      } else if (item.type === "trapezoid") {
        const inset = Math.min(item.width * 0.22, item.height * 0.65);
        points = [[item.x + inset, item.y], [item.x + item.width - inset, item.y], [item.x + item.width, item.y + item.height], [item.x, item.y + item.height]];
      } else {
        const count = item.type === "hexagon" ? 6 : 8;
        const cut = Math.min(item.width, item.height) * (item.type === "hexagon" ? 0.25 : 0.28);
        points = Array.from({ length: count }, (_, index) => {
          const angle = -Math.PI / 2 + index * Math.PI * 2 / count;
          return [item.x + item.width / 2 + Math.cos(angle) * (item.width / 2), item.y + item.height / 2 + Math.sin(angle) * (item.height / 2)] as [number, number];
        });
        if (item.type === "octagon") points = [[item.x+cut,item.y],[item.x+item.width-cut,item.y],[item.x+item.width,item.y+cut],[item.x+item.width,item.y+item.height-cut],[item.x+item.width-cut,item.y+item.height],[item.x+cut,item.y+item.height],[item.x,item.y+item.height-cut],[item.x,item.y+cut]];
      }
      return '<polygon points="' + points.map(point => point.join(",")).join(" ") + '" fill="' + item.color + '"/>' + text;
    }
    if (item.type === "text") return text;
    if (item.type === "square" || item.type === "rect") return '<rect x="' + item.x + '" y="' + item.y + '" width="' + item.width + '" height="' + item.height + '" fill="' + item.color + '"/>' + text;
    return '<rect x="' + item.x + '" y="' + item.y + '" width="' + item.width + '" height="' + item.height + '" fill="' + item.color + '"/>' + text;
  }).join("\n");

  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + WIDTH +
    '" height="' + HEIGHT + '" viewBox="0 0 ' + WIDTH + " " + HEIGHT +
    '"><rect width="100%" height="100%" fill="#fff"/>' + body + "</svg>";
}
