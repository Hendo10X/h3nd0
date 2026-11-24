import { isMac } from "../core/platform";

export interface Keybinding {
  /** e.g. "Mod+O", "Ctrl+Shift+Tab". Mod = Cmd on macOS, Ctrl elsewhere. */
  key: string;
  command: string;
}

/**
 * Defaults follow VS Code where it has a single-stroke binding. Split down uses Mod+Shift+\
 * because VS Code's own (Ctrl+K Ctrl+\) is a two-stroke chord; chords arrive with
 * keybinding import.
 */
export const DEFAULT_KEYBINDINGS: readonly Keybinding[] = [
  { key: "Mod+O", command: "file.open" },
  { key: "Mod+W", command: "tab.close" },
  { key: "Ctrl+Tab", command: "tab.next" },
  { key: "Ctrl+PageDown", command: "tab.next" },
  { key: "Ctrl+Shift+Tab", command: "tab.previous" },
  { key: "Ctrl+PageUp", command: "tab.previous" },
  { key: "Mod+Backslash", command: "pane.splitRight" },
  { key: "Mod+Shift+Backslash", command: "pane.splitDown" },
];

const MODIFIER_CODES = new Set([
  "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight",
  "AltLeft", "AltRight", "MetaLeft", "MetaRight",
]);

/**
 * Physical key code → the character that key types *unshifted* on the user's current layout,
 * e.g. on a UK keyboard "IntlBackslash" → "\" and "Backslash" → "#".
 * Null when the platform can't tell us (WKWebView/Safari has no Keyboard Map API).
 */
let layoutMap: ReadonlyMap<string, string> | null = null;

interface KeyboardMapApi {
  getLayoutMap(): Promise<Iterable<[string, string]>>;
}

/** Call at startup and when the window regains focus (the user may have switched layouts). */
export async function refreshKeyboardLayout(): Promise<void> {
  const keyboard = (navigator as Navigator & { keyboard?: KeyboardMapApi }).keyboard;
  if (!keyboard?.getLayoutMap) return;
  try {
    layoutMap = new Map(await keyboard.getLayoutMap());
  } catch {
    // Not allowed in this context (e.g. an unfocused iframe): keep the last known map.
  }
}

/** For tests. */
export function setKeyboardLayout(map: ReadonlyMap<string, string> | null): void {
  layoutMap = map;
}

/**
 * Turns a key event into the canonical string bindings are written in.
 *
 * Shortcuts match the character *printed on the key* in the user's layout, as VS Code does.
 * Ctrl+\ is the key labelled "\", wherever the layout puts it. Two details:
 * - We use the layout's *unshifted* character (from the layout map), not `event.key`,
 *   because Shift changes `key` ("\" becomes "|") and Ctrl+Alt can change it too.
 * - If that character isn't ASCII (Cyrillic, Greek…), we fall back to the physical US position.
 *   Otherwise Ctrl+O could never be pressed on a Russian layout.
 */
export function eventToKey(event: KeyboardEvent): string | null {
  if (MODIFIER_CODES.has(event.code)) return null;

  const name = event.code ? nameFromCode(event.code) : nameFromKey(event.key);
  if (name === null) return null;
  const parts: string[] = [];
  if (isMac ? event.metaKey : event.ctrlKey) parts.push("Mod");
  if (isMac && event.ctrlKey) parts.push("Ctrl");
  if (event.altKey) parts.push("Alt");
  if (event.shiftKey) parts.push("Shift");
  parts.push(name);
  return parts.join("+");
}

function nameFromCode(code: string): string {
  const printed = layoutMap?.get(code);
  if (printed !== undefined && printed.length === 1 && printed >= " " && printed <= "~") {
    return nameForChar(printed);
  }
  // Non-printing keys (Tab, PageDown, F1), non-ASCII layouts, or no layout map: physical position.
  return code.replace(/^Key(?=[A-Z]$)/, "").replace(/^Digit(?=\d$)/, "");
}

function nameForChar(char: string): string {
  if (/^[a-z]$/i.test(char)) return char.toUpperCase();
  return CODE_FOR_CHAR[char] ?? char;
}

const CODE_FOR_CHAR: Record<string, string> = {
  "\\": "Backslash", "/": "Slash", "[": "BracketLeft", "]": "BracketRight",
  ",": "Comma", ".": "Period", ";": "Semicolon", "'": "Quote", "`": "Backquote",
  "-": "Minus", "=": "Equal", " ": "Space",
};

/**
 * Fallback for events with an empty `code`. On-screen keyboards, some remote-desktop and
 * accessibility tools, and synthetic events only fill in `key`.
 */
function nameFromKey(key: string): string | null {
  if (key === "" || key === "Unidentified" || ["Shift", "Control", "Alt", "Meta"].includes(key)) return null;
  return nameForChar(key);
}

/** Bindings say "Ctrl" when they mean the Control key on every OS; off macOS that *is* Mod. */
function canonical(key: string): string {
  return isMac ? key : key.replace(/\bCtrl\b/, "Mod");
}

export function commandForEvent(bindings: readonly Keybinding[], event: KeyboardEvent): string | undefined {
  const key = eventToKey(event);
  if (key === null) return undefined;
  return bindings.find((b) => canonical(b.key) === key)?.command;
}
