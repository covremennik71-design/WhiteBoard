import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
});

test("renders the starter board and persists inline edits after reload", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Сохранить", exact: true })).toHaveCount(0);
  await expect(page.locator(".object")).toHaveCount(6);
  await expect(page.getByRole("heading", { name: "Инспектор" })).toBeVisible();

  const note = page.locator(".object.note textarea").first();
  await note.fill("Проверка автосохранения");
  await expect.poll(async () => page.evaluate(() => {
    const board = JSON.parse(localStorage.getItem("fallmuz2.board.v1") ?? "[]");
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
    const items = JSON.parse(localStorage.getItem("fallmuz2.board.v1") ?? "[]");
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

test("adds a rectangle, edits its text and clamps inspector geometry", async ({ page }) => {
  await page.getByRole("button", { name: "Прямоугольник" }).click();
  await page.locator(".board").click({ position: { x: 760, y: 590 } });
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
  await page.locator('input[type="file"]').setInputFiles({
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
});

test("maps Mouse 5 and Mouse 6 side buttons to undo and redo", async ({ page }) => {
  await page.getByRole("button", { name: "Прямоугольник" }).click();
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
  await expect(page.getByText("Параллелограмм", { exact: true })).toBeVisible();
});


test("keeps recently opened navigation visible across workspace sections", async ({ page }) => {
  await expect(page.getByText("НЕДАВНО ОТКРЫТЫЕ")).toBeVisible();
  await page.getByRole("button", { name: "Библиотека" }).click();
  await expect(page.getByRole("heading", { name: "Библиотека проектов" })).toBeVisible();
  await expect(page.getByText("НЕДАВНО ОТКРЫТЫЕ")).toBeVisible();
  await page.getByRole("button", { name: "Документы" }).click();
  await expect(page.getByRole("heading", { name: "Документы", exact: true })).toBeVisible();
  await expect(page.getByText("Хранилище не выбрано")).toBeVisible();
  await expect(page.getByRole("button", { name: "Выбрать папку" })).toBeVisible();
  await expect(page.getByText("НЕДАВНО ОТКРЫТЫЕ")).toBeVisible();
  await expect(page.getByRole("button", { name: "Сохранить", exact: true })).toHaveCount(0);
});
