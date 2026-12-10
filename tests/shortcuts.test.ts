import { describe, expect, it } from "vitest";
import { keyboardAction, mouseButtonAction } from "../src/lib/shortcuts";

describe("layout-independent keyboard shortcuts", () => {
  it("uses physical key codes instead of translated key characters", () => {
    expect(keyboardAction({ code: "KeyK", ctrlKey: true, metaKey: false, shiftKey: false })).toBe("search");
    expect(keyboardAction({ code: "KeyB", ctrlKey: false, metaKey: false, shiftKey: false })).toBe("tool:draw");
    expect(keyboardAction({ code: "KeyV", ctrlKey: false, metaKey: false, shiftKey: false })).toBe("tool:select");
  });

  it("supports save, undo and redo with Ctrl or Command", () => {
    expect(keyboardAction({ code: "KeyS", ctrlKey: true, metaKey: false, shiftKey: false })).toBe("save");
    expect(keyboardAction({ code: "KeyZ", ctrlKey: true, metaKey: false, shiftKey: false })).toBe("undo");
    expect(keyboardAction({ code: "KeyZ", ctrlKey: false, metaKey: true, shiftKey: true })).toBe("redo");
    expect(keyboardAction({ code: "KeyY", ctrlKey: true, metaKey: false, shiftKey: false })).toBe("redo");
  });

  it("supports zoom from the main and numpad keys", () => {
    expect(keyboardAction({ code: "Equal", ctrlKey: true, metaKey: false, shiftKey: true })).toBe("zoom-in");
    expect(keyboardAction({ code: "Minus", ctrlKey: true, metaKey: false, shiftKey: false })).toBe("zoom-out");
    expect(keyboardAction({ code: "NumpadAdd", ctrlKey: true, metaKey: false, shiftKey: false })).toBe("zoom-in");
    expect(keyboardAction({ code: "NumpadSubtract", ctrlKey: true, metaKey: false, shiftKey: false })).toBe("zoom-out");
  });

  it("maps the physical E key to eraser on any layout",()=>{
    expect(keyboardAction({code:"KeyE",ctrlKey:false,metaKey:false,shiftKey:false})).toBe("tool:erase");
    expect(keyboardAction({code:"KeyE",ctrlKey:true,metaKey:false,shiftKey:false})).toBeNull();
  });

  it("supports editing and tool shortcuts without modifier keys", () => {
    expect(keyboardAction({ code: "KeyP", ctrlKey: false, metaKey: false, shiftKey: false })).toBeNull();
    expect(keyboardAction({ code: "KeyR", ctrlKey: false, metaKey: false, shiftKey: false })).toBeNull();
    expect(keyboardAction({ code: "KeyT", ctrlKey: false, metaKey: false, shiftKey: false })).toBe("tool:text");
    expect(keyboardAction({ code: "Delete", ctrlKey: false, metaKey: false, shiftKey: false })).toBe("delete");
    expect(keyboardAction({ code: "Escape", ctrlKey: false, metaKey: false, shiftKey: false })).toBe("deselect");
  });

  it("does not match shortcuts by a translated character alone", () => {
    expect(keyboardAction({ code: "Unknown", ctrlKey: true, metaKey: false, shiftKey: false })).toBeNull();
  });
});

describe("mouse side-button shortcuts", () => {
  it("maps Mouse 5 / X1 to undo and Mouse 6 / X2 to redo", () => {
    expect(mouseButtonAction(3)).toBe("undo");
    expect(mouseButtonAction(4)).toBe("redo");
    expect(mouseButtonAction(0)).toBeNull();
    expect(mouseButtonAction(1)).toBeNull();
    expect(mouseButtonAction(2)).toBeNull();
  });
});
