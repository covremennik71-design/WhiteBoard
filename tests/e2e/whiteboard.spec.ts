import { expect, test, type Page } from "@playwright/test";


async function createPngBytes(page: Page): Promise<Buffer> {
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 4;
    canvas.height = 4;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas context unavailable");
    context.fillStyle = "#e52d3d";
    context.fillRect(0, 0, 4, 4);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(value => value ? resolve(value) : reject(new Error("PNG encoding failed")), "image/png");
    });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  return Buffer.from(bytes);
}

async function chooseImageFromPicker(page: Page, name = "photo.png") {
  const chooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Добавить изображение" }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({ name, mimeType: "image/png", buffer: await createPngBytes(page) });
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
});

test("still mounts the starter canvas when browser storage reads are blocked", async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = function () {
      throw new DOMException("Storage access is blocked", "SecurityError");
    };
  });
  await page.reload();
  await expect(page.locator(".board")).toBeVisible();
  await expect(page.locator(".object")).toHaveCount(6);
});

test("renders the starter board and persists inline edits after reload", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Сохранить", exact: true })).toHaveCount(0);
  await expect(page.locator(".object")).toHaveCount(6);
  await expect(page.getByRole("heading", { name: "Инспектор" })).toBeVisible();

  const note = page.locator(".object.note textarea").first();
  await note.fill("Проверка автосохранения");
  await expect.poll(async () => page.evaluate(() => {
    const board = JSON.parse(localStorage.getItem("whiteboardmbc.board.v1") ?? "[]");
    return board[0]?.content;
  })).toBe("Проверка автосохранения");

  await page.reload();
  await expect(page.locator(".object.note textarea").first()).toHaveValue("Проверка автосохранения");
});

test("draws with three brushes and nine colors, then autosaves the stroke", async ({ page }) => {
  await page.getByRole("button", { name: "Рисование" }).click();
  await expect(page.getByRole("button", { name: /^Кисть / })).toHaveCount(3);
  await expect(page.getByRole("button", { name: /^Цвет #/ })).toHaveCount(9);
  await page.getByRole("button", { name: "Кисть Маркер" }).click();
  await page.getByRole("button", { name: "Цвет #e52d3d" }).click();

  const board = page.locator(".board");
  const bounds = await board.boundingBox();
  if (!bounds) throw new Error("Canvas is not visible");

  await page.mouse.move(bounds.x + 260, bounds.y + 220);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 310, bounds.y + 245, { steps: 6 });
  await expect(page.locator(".drawing-preview path")).toHaveAttribute("d", /L /);
  await expect(page.locator(".stroke-layer")).toHaveCount(0);
  await page.mouse.move(bounds.x + 375, bounds.y + 285, { steps: 8 });
  await page.mouse.up();

  const stroke = page.locator(".stroke-layer");
  await expect(stroke).toHaveCount(1);
  await expect(stroke.locator("path")).toHaveAttribute("stroke", "#e52d3d");
  await expect(stroke.locator("path")).toHaveAttribute("stroke-width", "6");
  await expect(page.locator(".layers .stroke")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Экспорт JSON|Экспорт SVG/ })).toHaveCount(0);
  await expect.poll(async () => page.evaluate(() => {
    const items = JSON.parse(localStorage.getItem("whiteboardmbc.board.v1") ?? "[]");
    return items.find((item: { type: string }) => item.type === "stroke")?.brush ?? null;
  })).toBe("marker");

  await page.keyboard.press("Control+z");
  await expect(page.locator(".stroke-layer")).toHaveCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expect(page.locator(".stroke-layer")).toHaveCount(1);

  await page.reload();
  await expect(page.locator(".stroke-layer")).toHaveCount(1);
  await expect(page.locator(".stroke-layer path")).toHaveAttribute("stroke", "#e52d3d");
});



test("adds an image using the toolbar file picker", async ({ page }) => {
  await chooseImageFromPicker(page);
  const image = page.locator(".object.image");
  await expect(image).toHaveCount(1, { timeout: 5000 });
  await expect(image.locator("img")).toHaveAttribute("alt", "photo.png");
  await expect.poll(async () => page.evaluate(() => {
    const projects = JSON.parse(localStorage.getItem("whiteboardmbc.projects.v1") ?? "[]");
    const stored = projects.flatMap((project: { items: unknown[] }) => project.items)
      .find((item: { type: string }) => item.type === "image") as { imageId?: string; imageData?: string } | undefined;
    return Boolean(stored?.imageId) && stored?.imageData === undefined;
  })).toBe(true);
  await page.reload();
  const restored = page.locator(".object.image");
  await expect(restored).toHaveCount(1, { timeout: 5000 });
  await expect.poll(async () => restored.locator("img").evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
});

test("resizes a canvas image while preserving its aspect ratio", async ({ page }) => {
  await chooseImageFromPicker(page);
  const image = page.locator(".object.image");
  await expect(image).toHaveCount(1, { timeout: 5000 });
  const initial = await image.boundingBox();
  const handle = await image.locator(".resize-handle").boundingBox();
  if (!initial || !handle) throw new Error("Image resize handle missing");

  const originalRatio = initial.width / initial.height;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x + 50, handle.y + 35, { steps: 4 });
  await page.mouse.up();

  const resized = await image.boundingBox();
  if (!resized) throw new Error("Resized image missing");
  expect(resized.width).toBeGreaterThan(initial.width + 5);
  expect(Math.abs(resized.width / resized.height - originalRatio)).toBeLessThan(0.03);
});

test("clears the canvas and restores an image with undo", async ({ page }) => {
  await chooseImageFromPicker(page);
  await expect(page.locator(".object.image")).toHaveCount(1, { timeout: 5000 });

  page.once("dialog", dialog => { void dialog.accept(); });
  await page.locator(".clear-button").click({ timeout: 5000 });
  await expect(page.locator(".object.image")).toHaveCount(0, { timeout: 5000 });
  await page.keyboard.press("Control+z");
  await expect(page.locator(".object.image")).toHaveCount(1, { timeout: 5000 });
});


test("pastes images from clipboard even while a text field is focused and accepts dragged files",async({page})=>{
 await page.getByRole("textbox",{name:"Название доски"}).focus();
 await page.locator(".title").evaluate(async(element)=>{
  const canvas=document.createElement("canvas");canvas.width=8;canvas.height=8;
  const ctx=canvas.getContext("2d")!;ctx.fillStyle="#e52d3d";ctx.fillRect(0,0,8,8);
  const blob=await new Promise<Blob>(resolve=>canvas.toBlob(value=>resolve(value!),"image/png"));
  const clipboard=new DataTransfer();clipboard.items.add(new File([blob],"clipboard.png",{type:"image/png"}));
  element.dispatchEvent(new ClipboardEvent("paste",{clipboardData:clipboard,bubbles:true,cancelable:true}));
 });
 const pasted=page.locator(".object.image");
 await expect(pasted).toHaveCount(1);
 await expect.poll(async()=>pasted.locator("img").evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(0);
 await page.evaluate(async()=>{
  const canvas=document.createElement("canvas");canvas.width=8;canvas.height=8;
  const ctx=canvas.getContext("2d")!;ctx.fillStyle="#202020";ctx.fillRect(0,0,8,8);
  const blob=await new Promise<Blob>(resolve=>canvas.toBlob(value=>resolve(value!),"image/png"));
  const transfer=new DataTransfer();transfer.items.add(new File([blob],"dragged.png",{type:""}));
  const board=document.querySelector(".board")!;
  board.dispatchEvent(new DragEvent("dragover",{dataTransfer:transfer,bubbles:true,cancelable:true}));
  board.dispatchEvent(new DragEvent("drop",{dataTransfer:transfer,bubbles:true,cancelable:true,clientX:500,clientY:280}));
 });
 await expect(page.locator(".object.image")).toHaveCount(2);
});

test("brush and eraser widths are configurable, and eraser removes a stroke section live while the pointer is down",async({page})=>{
 await page.getByRole("button",{name:"Рисование"}).click();
 const bounds=await page.locator(".board").boundingBox();if(!bounds)throw new Error("Canvas missing");
 await page.getByRole("slider",{name:"Размер кисти"}).evaluate((e:HTMLInputElement)=>{e.value="16";e.dispatchEvent(new Event("input",{bubbles:true}));});
 await page.mouse.move(bounds.x+200,bounds.y+440);await page.mouse.down();await page.mouse.move(bounds.x+700,bounds.y+440,{steps:20});await page.mouse.up();
 await expect(page.locator(".stroke-layer path")).toHaveAttribute("stroke-width","16");
 await page.getByRole("button",{name:"Ластик"}).click();
 await page.getByRole("slider",{name:"Размер ластика"}).evaluate((e:HTMLInputElement)=>{e.value="40";e.dispatchEvent(new Event("input",{bubbles:true}));});
 await page.mouse.move(bounds.x+450,bounds.y+440);await page.mouse.down();await page.mouse.move(bounds.x+451,bounds.y+441);
 await expect(page.locator(".stroke-layer")).toHaveCount(2);
 await page.mouse.up();
 await expect(page.locator(".stroke-layer")).toHaveCount(2);
});

test("recent items panel fills the remaining sidebar height",async({page})=>{
 const aside=await page.locator(".left").boundingBox(),recent=await page.locator(".recent-block").boundingBox();
 if(!aside||!recent)throw new Error("Sidebar layout missing");
 expect(recent.height).toBeGreaterThan(aside.height*.4);
});

test("migrates existing board data to the renamed app storage namespace",async({page})=>{
 await page.evaluate(()=>{
  const legacyPrefix=["fall","muz2"].join("");
  localStorage.setItem(`${legacyPrefix}.board.v1`,JSON.stringify([{id:"legacy-note",type:"note",x:10,y:10,width:270,height:206,content:"Existing board kept",color:"#f6eee6"}]));
  localStorage.removeItem("whiteboardmbc.board.v1");localStorage.removeItem("whiteboardmbc.projects.v1");localStorage.removeItem("whiteboardmbc.active-project");
 });
 await page.reload();await expect(page.locator(".object.note textarea")).toHaveValue("Existing board kept");
 await expect.poll(async()=>page.evaluate(()=>localStorage.getItem("whiteboardmbc.board.v1"))).toContain("legacy-note");
});

test("adds a rectangle from an inner canvas layer, edits it and clamps inspector geometry", async ({ page }) => {
  await page.getByRole("button", { name: "Создать заметку" }).click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveCount(6);
  for (const shape of ["Прямоугольник", "Квадрат", "Параллелограмм", "Трапеция", "Шестиугольник", "Восьмиугольник"]) {
    await expect(page.getByRole("menuitem", { name: shape })).toBeVisible();
  }
  await page.getByRole("menuitem", { name: "Прямоугольник" }).click();
  await page.locator(".grid").evaluate((layer) => {
    const board = layer.parentElement!;
    const bounds = board.getBoundingClientRect();
    layer.dispatchEvent(new PointerEvent("pointerdown", {
      pointerId: 41, pointerType: "mouse", button: 0, bubbles: true, cancelable: true,
      clientX: bounds.left + 760, clientY: bounds.top + 590
    }));
  });
  await expect(page.locator(".object")).toHaveCount(7);

  const selected = page.locator(".object.selected");
  await expect(selected).toBeVisible();
  const shapeText = selected.locator("textarea");
  await shapeText.fill("QA RECTANGLE");
  await expect(page.locator(".layers button", { hasText: "QA RECTANGLE" })).toBeVisible();

  const xInput = page.locator(".fields input").nth(0);
  await xInput.fill("50000");
  await xInput.press("Tab");
  await expect(xInput).toHaveValue("1270");
  await expect.poll(async () => selected.evaluate((element) => {
    const left = Number.parseFloat((element as HTMLElement).style.left);
    const width = Number.parseFloat((element as HTMLElement).style.width);
    return left + width;
  })).toBeLessThanOrEqual(1600);
});

test("search filters visible objects and Ctrl+K focuses search", async ({ page }) => {
  await page.keyboard.press("Control+k");
  const search = page.getByRole("textbox", { name: "Найти на доске" });
  await expect(search).toBeFocused();
  await search.fill("01 / CONCEPT");
  await expect(page.locator(".object")).toHaveCount(1);
  await expect(page.locator(".object")).toHaveAttribute("aria-label", "Прямоугольник: 01 / CONCEPT");
});

test("imports valid JSON into the board", async ({ page }) => {
  const imported = {
    version: 1,
    title: "Imported QA board",
    items: [{
      id: "qa-import",
      type: "rect",
      x: 25, y: 30, width: 200, height: 90,
      content: "Imported object",
      color: "#e52d3d"
    }]
  };
  await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({
    name: "board.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(imported))
  });
  await expect(page.locator(".title")).toHaveValue("Imported QA board");
  await expect(page.locator(".object")).toHaveCount(1);
  await expect(page.locator(".object")).toHaveAttribute("aria-label", "Прямоугольник: Imported object");

});

test("resolves physical shortcuts when the active layout produces different characters", async ({ page }) => {
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", {
      key: "л", code: "KeyK", ctrlKey: true, bubbles: true, cancelable: true
    }));
  });
  await expect(page.getByRole("textbox", { name: "Найти на доске" })).toBeFocused();

  await page.getByRole("textbox", { name: "Найти на доске" }).press("Escape");
  await page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", {
      key: "и", code: "KeyB", bubbles: true, cancelable: true
    }));
  });
  await expect(page.getByRole("button", { name: "Рисование" })).toHaveClass(/chosen/);
  await page.evaluate(()=>window.dispatchEvent(new KeyboardEvent("keydown",{key:"у",code:"KeyE",bubbles:true,cancelable:true})));
  await expect(page.getByRole("button",{name:"Ластик"})).toHaveClass(/chosen/);
});

test("maps Mouse 5 and Mouse 6 side buttons to undo and redo", async ({ page }) => {
  await page.getByRole("button", { name: "Создать заметку" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Прямоугольник" }).click();
  await page.locator(".board").click({ position: { x: 760, y: 590 } });
  await expect(page.locator(".object")).toHaveCount(7);

  await page.evaluate(() => {
    window.dispatchEvent(new PointerEvent("pointerdown", {
      pointerType: "mouse", button: 3, bubbles: true, cancelable: true
    }));
  });
  await expect(page.locator(".object")).toHaveCount(6);

  await page.evaluate(() => {
    window.dispatchEvent(new PointerEvent("pointerdown", {
      pointerType: "mouse", button: 4, bubbles: true, cancelable: true
    }));
  });
  await expect(page.locator(".object")).toHaveCount(7);

  const prevented = await page.evaluate(() => {
    const event = new MouseEvent("auxclick", { button: 3, bubbles: true, cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(prevented).toBe(true);
});

test("shows the keyboard shortcuts dialog", async ({ page }) => {
  await page.getByRole("button", { name: "Горячие клавиши" }).click();
  await expect(page.getByRole("dialog", { name: "Горячие клавиши" })).toBeVisible();
  await expect(page.getByText("Меню фигур", { exact: true })).toBeVisible();
});


test("keeps recently opened navigation visible across workspace sections", async ({ page }) => {
  await expect(page.getByText("НЕДАВНО ОТКРЫТЫЕ", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Библиотека" }).click();
  await expect(page.getByRole("heading", { name: "Библиотека проектов" })).toBeVisible();
  await expect(page.getByText("НЕДАВНО ОТКРЫТЫЕ", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Документы" }).click();
  await expect(page.getByRole("heading", { name: "Документы", exact: true })).toBeVisible();
  await expect(page.getByText("Хранилище не выбрано")).toBeVisible();
  await expect(page.getByRole("button", { name: "Выбрать папку" })).toBeVisible();
  await expect(page.locator(".quick-access, .document-tabs")).toHaveCount(0);
  await expect(page.getByText("НЕДАВНО ОТКРЫТЫЕ", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Сохранить", exact: true })).toHaveCount(0);
});
