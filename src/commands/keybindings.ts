import { isMac } from "../core/platform";

export interface Keybinding {
  key: string;
  command: string;
}

// App shortcuts run before the editor's keymap, so none may collide with an editing key.
export const DEFAULT_KEYBINDINGS: readonly Keybinding[] = [
  { key: "Mod+P", command: "quickOpen.show" },
  { key: "Mod+Shift+P", command: "commandPalette.show" },
  { key: "Mod+O", command: "file.open" },
  { key: "Mod+S", command: "file.save" },
  { key: "Mod+N", command: "file.new" },
  { key: "Mod+Shift+N", command: "folder.new" },
  { key: "Mod+Alt+M", command: "file.moveToFolder" },
  { key: "Mod+K S", command: "file.saveAll" },
  { key: "Mod+K Mod+O", command: "folder.open" },
  { key: "Mod+K F", command: "folder.close" },
  { key: "Mod+B", command: "sidebar.toggle" },
  { key: "Mod+Shift+E", command: "sidebar.showFiles" },
  { key: "Mod+Shift+F", command: "search.show" },
  { key: "Mod+W", command: "tab.close" },
  { key: "Mod+K Shift+Enter", command: "tab.pin" },
  { key: "Ctrl+Tab", command: "tab.next" },
  { key: "Ctrl+PageDown", command: "tab.next" },
  { key: "Ctrl+Shift+Tab", command: "tab.previous" },
  { key: "Ctrl+PageUp", command: "tab.previous" },
  { key: "Mod+Backslash", command: "pane.splitRight" },
  { key: "Mod+K Mod+Backslash", command: "pane.splitDown" },
  { key: "Mod+Backquote", command: "terminal.toggle" },
  { key: "Mod+Alt+I", command: "insights.toggle" },
  { key: "Mod+I", command: "agent.ask" },
  { key: "Mod+Comma", command: "settings.open" },
];

const MODIFIER_CODES = new Set([
  "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight",
  "AltLeft", "AltRight", "MetaLeft", "MetaRight",
]);

let layoutMap: ReadonlyMap<string, string> | null = null;

interface KeyboardMapApi {
  getLayoutMap(): Promise<Iterable<[string, string]>>;
}

// TODO: WKWebView (macOS) has no Keyboard Map API, so macOS falls back to physical codes.
export async function refreshKeyboardLayout(): Promise<void> {
  const keyboard = (navigator as Navigator & { keyboard?: KeyboardMapApi }).keyboard;
  if (!keyboard?.getLayoutMap) return;
  try {
    layoutMap = new Map(await keyboard.getLayoutMap());
  } catch {
    return;
  }
}

export function setKeyboardLayout(map: ReadonlyMap<string, string> | null): void {
  layoutMap = map;
}

// Matches the printed character (UK "\" is IntlBackslash); non-Latin layouts use US positions.
// When the terminal has focus, only these app shortcuts run; every other key belongs to the shell
// (Ctrl+B, Ctrl+K, Ctrl+W… all mean something in readline and PSReadLine).
export const TERMINAL_PASSTHROUGH: ReadonlySet<string> = new Set([
  "terminal.toggle",
  "quickOpen.show",
  "commandPalette.show",
  "search.show",
  "tab.next",
  "tab.previous",
]);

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

function nameFromKey(key: string): string | null {
  if (key === "" || key === "Unidentified" || ["Shift", "Control", "Alt", "Meta"].includes(key)) return null;
  return nameForChar(key);
}

function canonical(key: string): string {
  return isMac ? key : key.replace(/\bCtrl\b/g, "Mod");
}

const CHAR_FOR_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(CODE_FOR_CHAR).map(([char, name]) => [name, char === " " ? "Space" : char]),
);

// Shows the printed character ("Ctrl+`") rather than the internal key name ("Ctrl+Backquote").
export function formatKey(key: string): string {
  const printed = key.replace(/\b(Backslash|Slash|BracketLeft|BracketRight|Comma|Period|Semicolon|Quote|Backquote|Minus|Equal)\b/g, (name) => CHAR_FOR_NAME[name] ?? name);
  return isMac ? printed.replace(/Mod\+/g, "⌘").replace(/Shift\+/g, "⇧").replace(/Alt\+/g, "⌥") : printed.replace(/Mod/g, "Ctrl");
}

export type KeyResult =
  | { kind: "none" }
  | { kind: "command"; command: string }
  | { kind: "pending"; prefix: string }
  | { kind: "unbound"; chord: string };

export class KeybindingResolver {
  private pending: string | null = null;

  constructor(private readonly bindings: readonly Keybinding[]) {}

  resolve(event: KeyboardEvent): KeyResult {
    const stroke = eventToKey(event);
    if (stroke === null) return { kind: "none" };

    const hadPending = this.pending !== null;
    const candidate = hadPending ? `${this.pending} ${stroke}` : stroke;
    this.pending = null;

    const exact = this.bindings.find((b) => canonical(b.key) === candidate);
    if (exact) return { kind: "command", command: exact.command };

    if (this.bindings.some((b) => canonical(b.key).startsWith(`${candidate} `))) {
      this.pending = candidate;
      return { kind: "pending", prefix: candidate };
    }
    return hadPending ? { kind: "unbound", chord: candidate } : { kind: "none" };
  }

  cancel(): void {
    this.pending = null;
  }
}
