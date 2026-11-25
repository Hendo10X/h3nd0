import { Show, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getVersion } from "@tauri-apps/api/app";
import { redo, selectAll, undo } from "@codemirror/commands";
import { activeEditor, type CursorInfo, type RevealTarget } from "./editor/Editor";
import { languageForPath } from "./editor/languages";
import { StatusBar, type StatusMessage } from "./statusbar/StatusBar";
import { Sidebar, type SidebarView } from "./sidebar/Sidebar";
import { QuickOpen, type QuickOpenItem } from "./search/QuickOpen";
import { TitleBar } from "./titlebar/TitleBar";
import { TerminalDock } from "./terminal/TerminalDock";
import { LanguageServers } from "./lsp/servers";
import { trustWorkspace } from "./core/lsp";
import { TrustPrompt } from "./workspace/TrustPrompt";
import { setGotoDefinition, setLanguageServers } from "./lsp/extension";
import { APP_MENU, shortcutFor } from "./titlebar/menu";
import { Workspace } from "./workspace/Workspace";
import { WorkspaceContext, type WorkspaceApi } from "./workspace/context";
import { Documents } from "./workspace/documents";
import * as L from "./workspace/layout";
import { CommandRegistry } from "./commands/commands";
import { DEFAULT_KEYBINDINGS, KeybindingResolver, TERMINAL_PASSTHROUGH, formatKey, refreshKeyboardLayout } from "./commands/keybindings";
import { isFsError, pickFile, pickWorkspace, readTextFile, type TextFile, type WorkspaceInfo } from "./core/fs";
import { listFiles } from "./core/search";
import { basename, isTauri, joinPath } from "./core/platform";

const DESKTOP_ONLY = "That needs the desktop app: pnpm tauri dev";

export function App() {
  let paneCounter = 0;
  const newPaneId = () => `pane-${++paneCounter}`;

  const documents = new Documents();
  const [layout, setLayout] = createSignal(L.createLayout(newPaneId()));
  const [cursor, setCursor] = createSignal<CursorInfo>({ line: 1, column: 1, selections: 1 });
  const [message, setMessage] = createSignal<StatusMessage | null>(null);
  const [workspace, setWorkspace] = createSignal<WorkspaceInfo | null>(null);
  const [sidebarOpen, setSidebarOpen] = createSignal(false);
  // TODO: persist sidebar width once settings.json exists.
  const [sidebarWidth, setSidebarWidth] = createSignal(260);
  const [sidebarView, setSidebarView] = createSignal<SidebarView>("files");
  const [searchFocusRequest, setSearchFocusRequest] = createSignal(0);
  const [reveal, setReveal] = createSignal<RevealTarget | null>(null);
  const [quickOpenVisible, setQuickOpenVisible] = createSignal(false);
  const [fileList, setFileList] = createSignal<{ root: string; files: string[] } | null>(null);
  const [indexing, setIndexing] = createSignal(false);
  const [terminalOpen, setTerminalOpen] = createSignal(false);
  const [terminalFocusRequest, setTerminalFocusRequest] = createSignal(0);

  const activePath = createMemo(() => L.focusedPane(layout()).active);
  const language = createMemo(() => {
    const path = activePath();
    return path === null ? null : languageForPath(path);
  });

  const showError = (text: string): void => {
    setMessage({ tone: "error", text });
  };

  function show(file: TextFile) {
    documents.add(file);
    setLayout((l) => L.openPath(l, file.path));
    setMessage(null);
  }

  let languageServers: LanguageServers | null = null;
  // Asked at most once per folder per session; "Not now" keeps language servers off until reopened.
  const [trustAsk, setTrustAsk] = createSignal<{ folder: string; serverName: string } | null>(null);
  const askedTrust = new Set<string>();
  createEffect(
    on(workspace, (ws) => {
      languageServers?.dispose();
      setTrustAsk(null);
      languageServers =
        ws && isTauri()
          ? new LanguageServers(ws.root, setMessage, (serverName) => {
              if (askedTrust.has(ws.root)) return;
              askedTrust.add(ws.root);
              setTrustAsk({ folder: ws.name, serverName });
            })
          : null;
      setLanguageServers(languageServers);
    }),
  );
  onCleanup(() => languageServers?.dispose());

  function closeTab(paneId: string, path: string) {
    setLayout((l) => L.closeTab(l, paneId, path));
    documents.remove(path);
    void languageServers?.close(path);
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

  async function openPath(path: string): Promise<string | null> {
    if (documents.get(path)) {
      setLayout((l) => L.openPath(l, path));
      return path;
    }
    try {
      const file = await readTextFile(path);
      show(file);
      return file.path;
    } catch (err) {
      showError(isFsError(err) ? `${basename(path)}: ${err.message}` : String(err));
      return null;
    }
  }

  async function revealTarget(target: RevealTarget) {
    const opened = await openPath(target.path);
    if (opened !== null) setReveal({ ...target, path: opened });
  }
  setGotoDefinition((target) => void revealTarget(target));

  // Shows the last listing at once, then refreshes it in the background.
  async function showQuickOpen() {
    setQuickOpenVisible(true);
    const ws = workspace();
    if (!ws || !isTauri()) return;
    setIndexing(true);
    try {
      const list = await listFiles();
      if (workspace()?.root !== ws.root) return;
      setFileList({ root: ws.root, files: list.files });
      if (list.truncated) setMessage({ tone: "info", text: `Only the first ${list.files.length.toLocaleString()} files are listed` });
    } catch (err) {
      showError(isFsError(err) ? err.message : String(err));
    } finally {
      setIndexing(false);
    }
  }

  const quickOpenItems = createMemo((): QuickOpenItem[] => {
    const ws = workspace();
    const list = fileList();
    if (ws && list?.root === ws.root) return list.files.map((rel) => ({ label: rel, path: joinPath(ws.root, rel) }));
    const open = new Set(L.panes(layout().root).flatMap((pane) => pane.tabs));
    return [...open].map((path) => ({ label: path, path }));
  });

  function showSidebarView(view: SidebarView) {
    setSidebarView(view);
    setSidebarOpen(true);
    if (view === "search") setSearchFocusRequest((n) => n + 1);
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

  const commands = new CommandRegistry();
  commands.register({ id: "file.open", title: "Open File…", run: openFileDialog });
  commands.register({ id: "folder.open", title: "Open Folder…", run: openFolder });
  commands.register({ id: "sidebar.toggle", title: "Toggle Sidebar", run: () => void setSidebarOpen((open) => !open) });
  commands.register({ id: "sidebar.showFiles", title: "Show Explorer", run: () => showSidebarView("files") });
  commands.register({ id: "search.show", title: "Search in Folder", run: () => showSidebarView("search") });
  commands.register({ id: "quickOpen.show", title: "Go to File…", run: showQuickOpen });
  commands.register({
    id: "terminal.toggle",
    title: "Toggle Terminal",
    run: () => {
      if (terminalOpen()) {
        setTerminalOpen(false);
        activeEditor()?.focus();
      } else {
        setTerminalOpen(true);
        setTerminalFocusRequest((n) => n + 1);
      }
    },
  });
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

  const onEditor = (action: (view: NonNullable<ReturnType<typeof activeEditor>>) => boolean) => () => {
    const view = activeEditor();
    if (!view) return;
    action(view);
    view.focus();
  };
  commands.register({ id: "edit.undo", title: "Undo", run: onEditor(undo) });
  commands.register({ id: "edit.redo", title: "Redo", run: onEditor(redo) });
  commands.register({ id: "edit.selectAll", title: "Select All", run: onEditor(selectAll) });

  const onWindow = (action: (win: ReturnType<typeof getCurrentWindow>) => Promise<void>) => async () => {
    if (!isTauri()) return showError(DESKTOP_ONLY);
    await action(getCurrentWindow());
  };
  commands.register({ id: "window.minimize", title: "Minimize", run: onWindow((w) => w.minimize()) });
  commands.register({ id: "window.toggleMaximize", title: "Maximize / Restore", run: onWindow((w) => w.toggleMaximize()) });
  commands.register({ id: "window.close", title: "Exit", run: onWindow((w) => w.close()) });
  commands.register({
    id: "help.about",
    title: "About h3nd0",
    run: async () => {
      const version = isTauri() ? await getVersion() : "dev";
      setMessage({ tone: "info", text: `h3nd0 ${version} · MIT licence` });
    },
  });

  const commandTitle = (id: string) => commands.all().find((c) => c.id === id)?.title ?? id;
  const shortcutLabel = (id: string) => {
    const key = shortcutFor(id, DEFAULT_KEYBINDINGS);
    return key === null ? null : formatKey(key);
  };

  const keys = new KeybindingResolver(DEFAULT_KEYBINDINGS);

  // Capture phase: app shortcuts run before the editor sees the key.
  const onKeyDown = (event: KeyboardEvent) => {
    const inTerminal = event.target instanceof Element && event.target.closest(".terminal") !== null;
    const result = keys.resolve(event);
    if (result.kind === "none") return;
    if (inTerminal && (result.kind !== "command" || !TERMINAL_PASSTHROUGH.has(result.command))) {
      keys.cancel();
      return;
    }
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
    reveal,
    focusPane: (paneId) => setLayout((l) => L.focusPane(l, paneId)),
    activateTab: (paneId, path) => setLayout((l) => L.activateTab(l, paneId, path)),
    closeTab,
    setRatio: (splitId, ratio) => setLayout((l) => L.setRatio(l, splitId, ratio)),
    reportCursor: setCursor,
    hasWorkspace: () => workspace() !== null,
    runCommand: (id) => commands.run(id),
    commandTitle,
    commandShortcut: shortcutLabel,
  };

  return (
    <WorkspaceContext.Provider value={workspaceApi}>
      <div class="app">
        <TitleBar menus={APP_MENU} titleFor={commandTitle} shortcutFor={shortcutLabel} onRun={(id) => commands.run(id)} />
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
            view={sidebarView()}
            onViewChange={setSidebarView}
            searchFocusRequest={searchFocusRequest()}
            onReveal={(target) => void revealTarget(target)}
          />
          <div class="app__main">
            <Workspace />
            <TerminalDock
              open={terminalOpen()}
              focusRequest={terminalFocusRequest()}
              onHide={() => {
                setTerminalOpen(false);
                activeEditor()?.focus();
              }}
              onError={showError}
            />
          </div>
        </div>
        <Show when={quickOpenVisible()}>
          <QuickOpen
            items={quickOpenItems()}
            loading={indexing()}
            onPick={(item) => void openPath(item.path)}
            onClose={() => setQuickOpenVisible(false)}
          />
        </Show>
        <Show when={trustAsk()}>
          {(ask) => (
            <TrustPrompt
              folder={ask().folder}
              serverName={ask().serverName}
              onDismiss={() => setTrustAsk(null)}
              onTrust={async () => {
                setTrustAsk(null);
                try {
                  await trustWorkspace();
                  languageServers?.retry();
                } catch (err) {
                  showError(isFsError(err) ? err.message : String(err));
                }
              }}
            />
          )}
        </Show>
        <StatusBar language={language()} cursor={activePath() === null ? null : cursor()} message={message()} />
      </div>
    </WorkspaceContext.Provider>
  );
}
