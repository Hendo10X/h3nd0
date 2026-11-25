import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_KEYBINDINGS, KeybindingResolver, TERMINAL_PASSTHROUGH, eventToKey, formatKey, setKeyboardLayout } from "./keybindings";

afterEach(() => setKeyboardLayout(null));

// Runs in Node, where isMac is false, so these describe Windows/Linux behaviour.
function key(code: string, mods: Partial<Pick<KeyboardEvent, "ctrlKey" | "shiftKey" | "altKey" | "metaKey">> = {}) {
  return { code, ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, ...mods } as KeyboardEvent;
}

describe("eventToKey", () => {
  it("names letters, digits and other keys by physical code", () => {
    expect(eventToKey(key("KeyO", { ctrlKey: true }))).toBe("Mod+O");
    expect(eventToKey(key("Digit1", { altKey: true }))).toBe("Alt+1");
    expect(eventToKey(key("Backslash", { ctrlKey: true, shiftKey: true }))).toBe("Mod+Shift+Backslash");
  });

  it("ignores a lone modifier press", () => {
    expect(eventToKey(key("ControlLeft", { ctrlKey: true }))).toBeNull();
  });

  it("falls back to `key` when `code` is empty (on-screen keyboards, synthetic events)", () => {
    const e = (k: string, mods = {}) => ({ ...key("", mods), key: k }) as KeyboardEvent;
    expect(eventToKey(e("\\", { ctrlKey: true }))).toBe("Mod+Backslash");
    expect(eventToKey(e("o", { ctrlKey: true }))).toBe("Mod+O");
    expect(eventToKey(e("Tab", { ctrlKey: true }))).toBe("Mod+Tab");
    expect(eventToKey(e("Control", { ctrlKey: true }))).toBeNull();
  });
});

describe("eventToKey with a keyboard layout map", () => {
  it("UK layout: the key labelled \\ (IntlBackslash) is Backslash; the key above Enter is #", () => {
    setKeyboardLayout(new Map([["IntlBackslash", "\\"], ["Backslash", "#"], ["KeyO", "o"]]));
    expect(eventToKey(key("IntlBackslash", { ctrlKey: true }))).toBe("Mod+Backslash");
    expect(eventToKey(key("Backslash", { ctrlKey: true }))).toBe("Mod+#");
    expect(eventToKey(key("KeyO", { ctrlKey: true }))).toBe("Mod+O");
  });

  it("AZERTY: shortcuts follow the printed letter, not the US position", () => {
    setKeyboardLayout(new Map([["KeyQ", "a"], ["KeyW", "z"], ["KeyZ", "w"]]));
    expect(eventToKey(key("KeyZ", { ctrlKey: true }))).toBe("Mod+W");
  });

  it("non-Latin layouts fall back to the physical US position", () => {
    setKeyboardLayout(new Map([["KeyO", "щ"]])); // Russian
    expect(eventToKey(key("KeyO", { ctrlKey: true }))).toBe("Mod+O");
  });

  it("non-printing keys always use the code", () => {
    setKeyboardLayout(new Map([["KeyO", "o"]]));
    expect(eventToKey(key("PageDown", { ctrlKey: true }))).toBe("Mod+PageDown");
  });
});

describe("KeybindingResolver", () => {
  const commandFor = (event: KeyboardEvent) => {
    const result = new KeybindingResolver(DEFAULT_KEYBINDINGS).resolve(event);
    return result.kind === "command" ? result.command : undefined;
  };

  it("splits right on a UK keyboard", () => {
    setKeyboardLayout(new Map([["IntlBackslash", "\\"], ["Backslash", "#"]]));
    expect(commandFor(key("IntlBackslash", { ctrlKey: true }))).toBe("pane.splitRight");
    expect(commandFor(key("Backslash", { ctrlKey: true }))).toBeUndefined();
  });

  it("matches Ctrl bindings as Mod off macOS", () => {
    expect(commandFor(key("Tab", { ctrlKey: true }))).toBe("tab.next");
    expect(commandFor(key("Tab", { ctrlKey: true, shiftKey: true }))).toBe("tab.previous");
  });

  it("requires the exact modifier set", () => {
    expect(commandFor(key("KeyO", { ctrlKey: true, shiftKey: true }))).toBeUndefined();
    expect(commandFor(key("KeyO"))).toBeUndefined();
  });

  it("resolves a two-stroke chord", () => {
    const resolver = new KeybindingResolver(DEFAULT_KEYBINDINGS);
    expect(resolver.resolve(key("KeyK", { ctrlKey: true }))).toEqual({ kind: "pending", prefix: "Mod+K" });
    // Releasing and re-pressing Ctrl between strokes is a lone modifier: the chord stays pending.
    expect(resolver.resolve(key("ControlLeft", { ctrlKey: true }))).toEqual({ kind: "none" });
    expect(resolver.resolve(key("KeyO", { ctrlKey: true }))).toEqual({ kind: "command", command: "folder.open" });
  });

  it("a wrong second stroke is reported and resets the chord", () => {
    const resolver = new KeybindingResolver(DEFAULT_KEYBINDINGS);
    resolver.resolve(key("KeyK", { ctrlKey: true }));
    expect(resolver.resolve(key("KeyX", { ctrlKey: true }))).toEqual({ kind: "unbound", chord: "Mod+K Mod+X" });
    // Back to normal: a plain Ctrl+O is file.open again, not the second half of a chord.
    expect(resolver.resolve(key("KeyO", { ctrlKey: true }))).toEqual({ kind: "command", command: "file.open" });
  });
});

describe("TERMINAL_PASSTHROUGH", () => {
  it("only names commands that have a keybinding", () => {
    const bound = new Set(DEFAULT_KEYBINDINGS.map((b) => b.command));
    for (const command of TERMINAL_PASSTHROUGH) expect(bound, command).toContain(command);
  });
});

describe("formatKey", () => {
  it("shows printed characters instead of key names", () => {
    expect(formatKey("Mod+Backquote")).toBe("Ctrl+`");
    expect(formatKey("Mod+K Mod+Backslash")).toBe("Ctrl+K Ctrl+\\");
    expect(formatKey("Mod+Shift+P")).toBe("Ctrl+Shift+P");
  });
});
