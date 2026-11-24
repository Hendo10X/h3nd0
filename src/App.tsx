import { createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import type { CursorInfo } from "./editor/Editor";
import { languageForPath } from "./editor/languages";
import { StatusBar, type StatusMessage } from "./statusbar/StatusBar";
import { Workspace } from "./workspace/Workspace";
import { WorkspaceContext, type WorkspaceApi } from "./workspace/context";
import { Documents } from "./workspace/documents";
import * as L from "./workspace/layout";
import { CommandRegistry } from "./commands/commands";
import { DEFAULT_KEYBINDINGS, commandForEvent, refreshKeyboardLayout } from "./commands/keybindings";
import { isFsError, readTextFile } from "./core/fs";
import { basename, isTauri } from "./core/platform";
import { WELCOME_FILE } from "./welcome";

export function App() {
  let paneCounter = 0;
  const newPaneId = () => `pane-${++paneCounter}`;

  const documents = new Documents();
  documents.add(WELCOME_FILE);

  const [layout, setLayout] = createSignal(L.createLayout(newPaneId(), [WELCOME_FILE.path]));
  const [cursor, setCursor] = createSignal<CursorInfo>({ line: 1, column: 1, selections: 1 });
  const [message, setMessage] = createSignal<StatusMessage | null>(null);

  const activePath = createMemo(() => L.focusedPane(layout()).active);
  const language = createMemo(() => {
    const path = activePath();
    return path === null ? null : languageForPath(path);
  });

  // One file is open in at most one tab, so closing its tab closes the document.
  function closeTab(paneId: string, path: string) {
    setLayout((l) => L.closeTab(l, paneId, path));
    documents.remove(path);
  }

  async function openFile() {
    if (!isTauri()) {
      setMessage({ tone: "error", text: "Opening files needs the desktop app: pnpm tauri dev" });
      return;
    }
    const path = await open({ multiple: false, directory: false });
    if (path === null) return; // user cancelled the dialog
    try {
      documents.add(await readTextFile(path));
      setLayout((l) => L.openPath(l, path));
      setMessage(null);
    } catch (err) {
      setMessage({ tone: "error", text: isFsError(err) ? `${basename(path)}: ${err.message}` : String(err) });
    }
  }

  // ── commands ──────────────────────────────────────────────────────────
  const commands = new CommandRegistry();
  commands.register({ id: "file.open", title: "Open File…", run: openFile });
  commands.register({
    id: "tab.close",
    title: "Close Tab",
    run: () => {
      const pane = L.focusedPane(layout());
      if (pane.active !== null) closeTab(pane.id, pane.active);
      else setLayout((l) => L.closePane(l, pane.id));
    },
  });
  commands.register({
    id: "tab.next",
    title: "Next Tab",
    run: () => {
      setLayout((l) => L.cycleTab(l, 1));
    },
  });
  commands.register({
    id: "tab.previous",
    title: "Previous Tab",
    run: () => {
      setLayout((l) => L.cycleTab(l, -1));
    },
  });
  // Ids are generated *before* the updater: updater functions should be pure.
  commands.register({
    id: "pane.splitRight",
    title: "Split Right",
    run: () => {
      const id = newPaneId();
      setLayout((l) => L.splitFocused(l, "row", id));
    },
  });
  commands.register({
    id: "pane.splitDown",
    title: "Split Down",
    run: () => {
      const id = newPaneId();
      setLayout((l) => L.splitFocused(l, "column", id));
    },
  });

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented) return; // the editor already handled it
    const command = commandForEvent(DEFAULT_KEYBINDINGS, event);
    if (command === undefined) return;
    event.preventDefault();
    commands.run(command);
  };
  window.addEventListener("keydown", onKeyDown);
  onCleanup(() => window.removeEventListener("keydown", onKeyDown));

  // The keyboard layout can change while we're in the background (Win+Space, Ctrl+Shift).
  const onWindowFocus = () => void refreshKeyboardLayout();
  void refreshKeyboardLayout();
  window.addEventListener("focus", onWindowFocus);
  onCleanup(() => window.removeEventListener("focus", onWindowFocus));

  createEffect(() => {
    const path = activePath();
    if (isTauri()) void getCurrentWindow().setTitle(path === null ? "h3nd0" : `${basename(path)} — h3nd0`);
  });

  const workspace: WorkspaceApi = {
    layout,
    documents,
    focusPane: (paneId) => setLayout((l) => L.focusPane(l, paneId)),
    activateTab: (paneId, path) => setLayout((l) => L.activateTab(l, paneId, path)),
    closeTab,
    setRatio: (splitId, ratio) => setLayout((l) => L.setRatio(l, splitId, ratio)),
    reportCursor: setCursor,
  };

  return (
    <WorkspaceContext.Provider value={workspace}>
      <div class="app">
        <Workspace />
        <StatusBar language={language()} cursor={activePath() === null ? null : cursor()} message={message()} />
      </div>
    </WorkspaceContext.Provider>
  );
}
