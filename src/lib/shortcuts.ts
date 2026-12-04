export type ShortcutAction =
  | "save"
  | "search"
  | "zoom-in"
  | "zoom-out"
  | "undo"
  | "redo"
  | "delete"
  | "deselect"
  | "tool:select"
  | "tool:draw"
  | "tool:erase"
  | "tool:note"
  | "tool:rect"
  | "tool:para"
  | "tool:text"
  | "tool:line";

/**
 * Resolve shortcuts from physical key positions (KeyboardEvent.code), not
 * translated characters (KeyboardEvent.key). This makes bindings identical
 * across Russian, English and other keyboard layouts.
 */
export function keyboardAction(
  event: Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey" | "shiftKey">
): ShortcutAction | null {
  const modifier = event.ctrlKey || event.metaKey;
  if (modifier) {
    switch (event.code) {
      case "KeyS": return "save";
      case "KeyK": return "search";
      case "KeyZ": return event.shiftKey ? "redo" : "undo";
      case "KeyY": return "redo";
      case "Equal":
      case "NumpadAdd": return "zoom-in";
      case "Minus":
      case "NumpadSubtract": return "zoom-out";
    }
    return null;
  }

  switch (event.code) {
    case "KeyV": return "tool:select";
    case "KeyB": return "tool:draw";
    case "KeyE": return "tool:erase";
    case "KeyN": return "tool:note";
    case "KeyR": return "tool:rect";
    case "KeyP": return "tool:para";
    case "KeyT": return "tool:text";
    case "KeyL": return "tool:line";
    case "Delete":
    case "Backspace": return "delete";
    case "Escape": return "deselect";
    default: return null;
  }
}

/**
 * Browser PointerEvent.button values for the two standard side buttons:
 * 3 = X1 / Mouse 5 (back), 4 = X2 / Mouse 6 (forward).
 * They are mapped to undo and redo in the board workspace.
 */
export function mouseButtonAction(button: number): "undo" | "redo" | null {
  if (button === 3) return "undo";
  if (button === 4) return "redo";
  return null;
}
