import type { Keybinding } from "../commands/keybindings";
import { isMac } from "../core/platform";

export type MenuEntry = { kind: "command"; command: string } | { kind: "separator" };

export interface Menu {
  label: string;
  entries: readonly MenuEntry[];
}

const cmd = (command: string): MenuEntry => ({ kind: "command", command });
const separator: MenuEntry = { kind: "separator" };

export const APP_MENU: readonly Menu[] = [
  {
    label: "File",
    entries: [
      cmd("file.new"),
      cmd("folder.new"),
      separator,
      cmd("file.open"),
      cmd("folder.open"),
      cmd("folder.close"),
      cmd("quickOpen.show"),
      separator,
      cmd("file.save"),
      cmd("file.saveAll"),
      separator,
      cmd("file.moveToFolder"),
      separator,
      cmd("settings.open"),
      separator,
      cmd("tab.close"),
      separator,
      cmd("window.close"),
    ],
  },
  {
    label: "Edit",
    entries: [
      cmd("edit.undo"),
      cmd("edit.redo"),
      separator,
      cmd("edit.find"),
      cmd("edit.replace"),
      cmd("edit.selectAll"),
      separator,
      cmd("search.show"),
    ],
  },
  {
    label: "View",
    entries: [
      cmd("commandPalette.show"),
      separator,
      cmd("sidebar.toggle"),
      cmd("sidebar.showFiles"),
      cmd("search.show"),
      cmd("terminal.toggle"),
      cmd("insights.toggle"),
      separator,
      cmd("pane.splitRight"),
      cmd("pane.splitDown"),
    ],
  },
  {
    label: "Agent",
    entries: [cmd("agent.ask"), cmd("agent.review"), separator, cmd("agent.stop")],
  },
  {
    label: "Window",
    entries: [cmd("window.minimize"), cmd("window.toggleMaximize"), separator, cmd("tab.next"), cmd("tab.previous"), cmd("tab.pin")],
  },
  {
    label: "Help",
    entries: [cmd("help.about")],
  },
];

// Display only: CodeMirror's keymap handles these keys, not the app keybindings.
const EDITOR_KEYS: Record<string, string> = {
  "edit.undo": "Mod+Z",
  "edit.redo": isMac ? "Mod+Shift+Z" : "Mod+Y",
  "edit.selectAll": "Mod+A",
  "edit.find": "Mod+F",
  "edit.replace": "Mod+H",
};

export function shortcutFor(command: string, bindings: readonly Keybinding[]): string | null {
  return bindings.find((b) => b.command === command)?.key ?? EDITOR_KEYS[command] ?? null;
}

export function menuCommands(menus: readonly Menu[]): string[] {
  return menus.flatMap((menu) => menu.entries.flatMap((e) => (e.kind === "command" ? [e.command] : [])));
}

// Index of the next selectable entry, skipping separators and wrapping around.
export function nextEntry(entries: readonly MenuEntry[], from: number, delta: 1 | -1): number {
  const n = entries.length;
  for (let step = 1; step <= n; step++) {
    const i = (((from + delta * step) % n) + n) % n;
    if (entries[i]?.kind === "command") return i;
  }
  return from;
}
