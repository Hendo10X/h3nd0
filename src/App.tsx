import { createEffect, createMemo, createSignal, onCleanup } from "solid-js";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { CursorInfo } from "./editor/Editor";
import { languageForPath } from "./editor/languages";
import { StatusBar, type StatusMessage } from "./statusbar/StatusBar";
import { Sidebar } from "./sidebar/Sidebar";
import { Workspace } from "./workspace/Workspace";
import { WorkspaceContext, type WorkspaceApi } from "./workspace/context";
import { Documents } from "./workspace/documents";
import * as L from "./workspace/layout";
import { CommandRegistry } from "./commands/commands";
import { DEFAULT_KEYBINDINGS, KeybindingResolver, formatKey, refreshKeyboardLayout } from "./commands/keybindings";
import { isFsError, pickFile, pickWorkspace, readTextFile, type TextFile, type WorkspaceInfo } from "./core/fs";
import { basename, isTauri } from "./core/platform";
import { WELCOME_FILE } from "./welcome";

const DESKTOP_ONLY = "That needs the desktop app: pnpm tauri dev";

export function App() {
  let paneCounter = 0;
  const newPaneId = () => `pane-${++paneCounter}`;

  const documents = new Documents();
  documents.add(WELCOME_FILE);

  const [layout, setLayout] = createSignal(L.createLayout(newPaneId(), [WELCOME_FILE.path]));
  const [cursor, setCursor] = createSignal<CursorInfo>({ line: 1, column: 1, selections: 1 });
  const [message, setMessage] = createSignal<StatusMessage | null>(null);
  const [workspace, setWorkspace] = createSignal<WorkspaceInfo | null>(null);
  const [sidebarOpen, setSidebarOpen] = createSignal(false);
  const [sidebarWidth, setSidebarWidth] = createSignal(260);

  const activePath = createMemo(() => L.focusedPane(layout()).active);
  const language = createMemo(() => {
    const path = activePath();
    return path === null ? null : languageForPath(path);
  });

  const showError = (text: string): void => {
    setMessage({ tone: "error", text });
  };

  // ── files ─────────────────────────────────────────────────────────────

  function show(file: TextFile) {
    documents.add(file);
    setLayout((l) => L.openPath(l, file.path));
    setMessage(null);
  }

  // One file is open in at most one tab, so closing its tab closes the document.
  function closeTab(paneId: string, path: string) {
    setLayout((l) => L.closeTab(l, paneId, path));
    documents.remove(path);
  }

  async function openFileDialog() {
    if (!isTauri()) return showError(DESKTOP_ONLY);
    try {
      const file = await pickFile();
      if (file) show(file);
    } catch (err) {
      showError(isFsError(err) ? err.message : String(err));
    }
  }

  /** From the file tree. Already-open files are focused, not re-read (that would drop edits). */
  async function openPath(path: string) {
    if (documents.get(path)) {
      setLayout((l) => L.openPath(l, path));
      return;
    }
    try {
      show(await readTextFile(path));
    } catch (err) {
      showError(isFsError(err) ? `${basename(path)}: ${err.message}` : String(err));
    }
  }

  async function openFolder() {
    if (!isTauri()) return showError(DESKTOP_ONLY);
    try {
      const picked = await pickWorkspace();
      if (!picked) return;
      setWorkspace(picked);
      setSidebarOpen(true);
      setMessage(null);
    } catch (err) {
      showError(isFsError(err) ? err.message : String(err));
    }
  }

  // ── commands ──────────────────────────────────────────────────────────

  const commands = new CommandRegistry();
  commands.register({ id: "file.open", title: "Open File…", run: openFileDialog });
  commands.register({ id: "folder.open", title: "Open Folder…", run: openFolder });
  commands.register({ id: "sidebar.toggle", title: "Toggle File Tree", run: () => void setSidebarOpen((open) => !open) });
  commands.register({
    id: "tab.close",
    title: "Close Tab",
    run: () => {
      const pane = L.focusedPane(layout());
      if (pane.active !== null) closeTab(pane.id, pane.active);
      else setLayout((l) => L.closePane(l, pane.id));
    },
  });
  commands.register({ id: "tab.next", title: "Next Tab", run: () => void setLayout((l) => L.cycleTab(l, 1)) });
  commands.register({ id: "tab.previous", title: "Previous Tab", run: () => void setLayout((l) => L.cycleTab(l, -1)) });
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

  // ── keyboard ──────────────────────────────────────────────────────────

  const keys = new KeybindingResolver(DEFAULT_KEYBINDINGS);

  // Capture phase: runs before the editor sees the key, so app shortcuts win and a chord's
  // second stroke is never typed into the document.
  const onKeyDown = (event: KeyboardEvent) => {
    const result = keys.resolve(event);
    if (result.kind === "none") return;
    event.preventDefault();
    event.stopPropagation();

    if (result.kind === "pending") {
      setMessage({ tone: "info", text: `${formatKey(result.prefix)} pressed, waiting for the next key…` });
    } else if (result.kind === "unbound") {
      setMessage({ tone: "info", text: `${formatKey(result.chord)} isn't a shortcut` });
    } else {
      if (message()?.tone === "info") setMessage(null);
      commands.run(result.command);
    }
  };
  window.addEventListener("keydown", onKeyDown, { capture: true });
  onCleanup(() => window.removeEventListener("keydown", onKeyDown, { capture: true }));

  // The keyboard layout can change while we're in the background (Win+Space, Ctrl+Shift).
  const onWindowFocus = () => void refreshKeyboardLayout();
  void refreshKeyboardLayout();
  window.addEventListener("focus", onWindowFocus);
  onCleanup(() => window.removeEventListener("focus", onWindowFocus));

  createEffect(() => {
    const parts = [activePath(), workspace()?.name].filter((p): p is string => Boolean(p));
    const title = [...parts.map((p, i) => (i === 0 && activePath() ? basename(p) : p)), "h3nd0"].join(" — ");
    if (isTauri()) void getCurrentWindow().setTitle(title);
  });

  const workspaceApi: WorkspaceApi = {
    layout,
    documents,
    focusPane: (paneId) => setLayout((l) => L.focusPane(l, paneId)),
    activateTab: (paneId, path) => setLayout((l) => L.activateTab(l, paneId, path)),
    closeTab,
    setRatio: (splitId, ratio) => setLayout((l) => L.setRatio(l, splitId, ratio)),
    reportCursor: setCursor,
  };

  return (
    <WorkspaceContext.Provider value={workspaceApi}>
      <div class="app">
        <div class="app__body">
          <Sidebar
            open={sidebarOpen()}
            width={sidebarWidth()}
            onResize={setSidebarWidth}
            workspace={workspace()}
            activePath={activePath()}
            onOpenFolder={() => commands.run("folder.open")}
            onOpenFile={(path) => void openPath(path)}
            onError={showError}
          />
          <Workspace />
        </div>
        <StatusBar language={language()} cursor={activePath() === null ? null : cursor()} message={message()} />
      </div>
    </WorkspaceContext.Provider>
  );
}
