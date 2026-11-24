import { describe, expect, it } from "vitest";
import { DEFAULT_KEYBINDINGS } from "../commands/keybindings";
import { APP_MENU, menuCommands, nextEntry, shortcutFor, type MenuEntry } from "./menu";

describe("shortcutFor", () => {
  it("returns the first binding for a command", () => {
    expect(shortcutFor("tab.next", DEFAULT_KEYBINDINGS)).toBe("Ctrl+Tab");
  });

  it("falls back to the editor's own keys", () => {
    expect(shortcutFor("edit.undo", DEFAULT_KEYBINDINGS)).toBe("Mod+Z");
  });

  it("returns null for unbound commands", () => {
    expect(shortcutFor("help.about", DEFAULT_KEYBINDINGS)).toBeNull();
  });
});

describe("APP_MENU", () => {
  it("never starts, ends, or doubles up on separators", () => {
    for (const menu of APP_MENU) {
      const kinds = menu.entries.map((e) => e.kind).join(",");
      expect(kinds, menu.label).not.toMatch(/^separator|separator$|separator,separator/);
    }
  });

  it("lists every keyboard-bound command somewhere", () => {
    const listed = new Set(menuCommands(APP_MENU));
    for (const binding of DEFAULT_KEYBINDINGS) expect(listed, binding.command).toContain(binding.command);
  });
});

describe("nextEntry", () => {
  const entries: MenuEntry[] = [
    { kind: "command", command: "a" },
    { kind: "separator" },
    { kind: "command", command: "b" },
  ];

  it("skips separators", () => {
    expect(nextEntry(entries, 0, 1)).toBe(2);
    expect(nextEntry(entries, 2, -1)).toBe(0);
  });

  it("wraps around", () => {
    expect(nextEntry(entries, 2, 1)).toBe(0);
    expect(nextEntry(entries, 0, -1)).toBe(2);
  });

  it("starts from -1 to select the first entry", () => {
    expect(nextEntry(entries, -1, 1)).toBe(0);
  });
});
