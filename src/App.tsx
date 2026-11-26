import { Show, batch, createEffect, createMemo, createSignal, on, onCleanup } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getVersion } from "@tauri-apps/api/app";
import { redo, selectAll, undo } from "@codemirror/commands";
import { activeEditor, type CursorInfo, type RevealTarget } from "./editor/Editor";
import { openFind } from "./editor/findPanel";
import { languageForPath } from "./editor/languages";
import { StatusBar, type StatusMessage } from "./statusbar/StatusBar";
import { Sidebar, type SidebarView } from "./sidebar/Sidebar";
import { QuickOpen, type QuickOpenItem } from "./search/QuickOpen";
import { TitleBar } from "./titlebar/TitleBar";
import { TerminalDock } from "./terminal/TerminalDock";
import { InsightsPanel } from "./insights/InsightsPanel";
import { createAgentController, type AgentStats } from "./agents/controller";
import { AgentPrompt } from "./agents/AgentPrompt";
import { AgentCard } from "./agents/AgentCard";
import { ReviewPanel } from "./agents/ReviewPanel";
import type { AgentKind } from "./core/agents";
import { SettingsPanel } from "./settings/SettingsPanel";
import { AUTO_SAVE_DELAY_MS, DEFAULT_SETTINGS, parseSettings, type Settings } from "./settings/settings";
import {
  availableAgents,
  clearSecret,
  loadSettings,
  saveSettings,
  secretStatus,
  setSecret,
  type AvailableAgent,
  type SecretName,
  type SecretStatus,
} from "./core/settings";
import { setWordWrap } from "./editor/Editor";
import { projectInsights, type ProjectInsights } from "./core/insights";
import { LanguageServers, familyFor, type ServerStatus } from "./lsp/servers";
import { detectIndent, formatIndent } from "./editor/indent";
import type { FileStatus } from "./statusbar/StatusBar";
import { trustWorkspace } from "./core/lsp";
import { TrustPrompt } from "./workspace/TrustPrompt";
import { setGotoDefinition, setLanguageServers } from "./lsp/extension";
import { APP_MENU, shortcutFor } from "./titlebar/menu";
import { TabBar, Workspace } from "./workspace/Workspace";
import { WorkspaceContext, type WorkspaceApi } from "./workspace/context";
import { Documents } from "./workspace/documents";
import { createFileActions } from "./workspace/fileActions";
import { Dialog, type DialogRequest } from "./ui/Dialog";
import * as L from "./workspace/layout";
import { CommandRegistry } from "./commands/commands";
import { DEFAULT_KEYBINDINGS, KeybindingResolver, TERMINAL_PASSTHROUGH, formatKey, refreshKeyboardLayout } from "./commands/keybindings";
import {
  isFsError,
  loadUiState,
  onFsChanged,
  openRecentFolder,
  pickFile,
  pickWorkspace,
  closeWorkspace,
  moveEntry,
  readTextFile,
  recentFolders as loadRecentFolders,
  saveUiState,
  type TextFile,
  type WorkspaceInfo,
} from "./core/fs";
import { addRecentFile, parseUiState, type RecentFile, type UiState } from "./workspace/session";
import { listFiles } from "./core/search";
import { basename, isTauri, isWithin, joinPath } from "./core/platform";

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
  const [sidebarWidth, setSidebarWidth] = createSignal(260);
  const [recentFolders, setRecentFolders] = createSignal<string[]>([]);
  const [recentFiles, setRecentFiles] = createSignal<RecentFile[]>([]);
  const [sidebarView, setSidebarView] = createSignal<SidebarView>("files");
  const [searchFocusRequest, setSearchFocusRequest] = createSignal(0);
  const [reveal, setReveal] = createSignal<RevealTarget | null>(null);
  const [paletteMode, setPaletteMode] = createSignal<"files" | "commands" | "folders" | null>(null);
  const [createRequest, setCreateRequest] = createSignal<{ isDir: boolean; n: number } | null>(null);
  const [treeSelection, setTreeSelection] = createSignal<string | null>(null);
  const [moveSource, setMoveSource] = createSignal<string | null>(null);
  const [fileList, setFileList] = createSignal<{ root: string; files: string[] } | null>(null);
  const [indexing, setIndexing] = createSignal(false);
  const [terminalOpen, setTerminalOpen] = createSignal(false);
  const [insightsOpen, setInsightsOpen] = createSignal(false);
  const [insights, setInsights] = createSignal<{ root: string; data: ProjectInsights } | null>(null);
  const [insightsLoading, setInsightsLoading] = createSignal(false);
  const [insightsError, setInsightsError] = createSignal<string | null>(null);
  const [agentKind, setAgentKind] = createSignal<AgentKind>("claude");
  const [agentStats, setAgentStats] = createSignal<Record<string, AgentStats>>({});
  const [agentPromptOpen, setAgentPromptOpen] = createSignal(false);
  const [reviewOpen, setReviewOpen] = createSignal(false);
  const [settings, setSettings] = createSignal<Settings>(DEFAULT_SETTINGS);
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [secrets, setSecrets] = createSignal<SecretStatus>({ anthropic: false, gemini: false });
  const [installedAgents, setInstalledAgents] = createSignal<AvailableAgent[]>([]);
  const [terminalFocusRequest, setTerminalFocusRequest] = createSignal(0);

  const activePath = createMemo(() => L.focusedPane(layout()).active);
  const language = createMemo(() => {
    const path = activePath();
    return path === null ? null : languageForPath(path);
  });

  const showError = (text: string): void => {
    setMessage({ tone: "error", text });
  };

  const [dialog, setDialog] = createSignal<DialogRequest | null>(null);
  const ask = <T extends string>(request: Omit<DialogRequest<T>, "resolve">) =>
    new Promise<T | null>((resolve) =>
      setDialog({
        ...request,
        resolve: (choice) => {
          setDialog(null);
          resolve(choice as T | null);
        },
      }),
    );

  const [dirty, setDirty] = createSignal<ReadonlySet<string>>(new Set());
  documents.onDirtyChange = (path, isDirty) =>
    setDirty((prev) => {
      const next = new Set(prev);
      if (isDirty) next.add(path);
      else next.delete(path);
      return next;
    });
  const files = createFileActions(documents, setMessage, ask);

  function show(file: TextFile) {
    documents.add(file);
    setLayout((l) => L.openPath(l, file.path));
    setMessage(null);
    const ws = workspace();
    if (ws && isWithin(file.path, ws.root)) setRecentFiles((list) => addRecentFile(list, { path: file.path, folder: ws.root }));
  }

  let languageServers: LanguageServers | null = null;
  // Bumped whenever servers are replaced or change state, so status bar memos re-read them.
  const [lspVersion, setLspVersion] = createSignal(0);
  const [problems, setProblems] = createSignal({ errors: 0, warnings: 0 });
  createEffect(() => {
    lspVersion();
    const path = activePath();
    const lsp = languageServers;
    if (!path || !lsp) return setProblems({ errors: 0, warnings: 0 });
    const count = (list: { severity?: number }[]) =>
      setProblems({
        errors: list.filter((d) => (d.severity ?? 1) === 1).length,
        warnings: list.filter((d) => d.severity === 2).length,
      });
    count(lsp.diagnosticsFor(path));
    onCleanup(lsp.onDiagnostics(path, count));
  });

  const serverLabel = (status: ServerStatus | null): FileStatus["server"] => {
    if (!status) return null;
    switch (status.state) {
      case "running":
        return { label: status.name, tone: "ok", title: `${status.name} language server is running` };
      case "starting":
        return { label: "Starting…", tone: "busy", title: "Starting the language server" };
      case "untrusted":
        return { label: "Untrusted", tone: "warn", title: `${status.name} needs you to trust this folder` };
      case "missing":
        return { label: "No server", tone: "off", title: "No language server installed for this language" };
      case "stopped":
        return { label: "Stopped", tone: "warn", title: "The language server stopped" };
      case "failed":
        return { label: "Failed", tone: "warn", title: "The language server failed to start" };
    }
  };

  const fileStatus = createMemo((): FileStatus | null => {
    lspVersion();
    const path = activePath();
    const doc = path ? documents.get(path) : undefined;
    if (!path || !doc) return null;
    const family = familyFor(path);
    return {
      ...problems(),
      server: family && languageServers ? serverLabel(languageServers.statusOf(family)) : null,
      eol: doc.eol === "\r\n" ? "CRLF" : "LF",
      indent: formatIndent(detectIndent(doc.file.text)),
    };
  });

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
      setLspVersion((v) => v + 1);
      languageServers?.onStatusChange(() => setLspVersion((v) => v + 1));
    }),
  );
  onCleanup(() => languageServers?.dispose());

  async function closeTab(paneId: string, path: string) {
    if (!(await files.confirmDiscard([path]))) return;
    setLayout((l) => L.closeTab(l, paneId, path));
    documents.remove(path);
    void languageServers?.close(path);
  }

  const openUnder = (prefix: string) => L.panes(layout().root).flatMap((pane) => pane.tabs).filter((tab) => isWithin(tab, prefix));

  function canChange(path: string): boolean {
    const unsaved = openUnder(path).filter((tab) => documents.isDirty(tab));
    if (unsaved.length === 0) return true;
    showError(`Save or close ${basename(unsaved[0]!)} first`);
    return false;
  }

  // Tabs of renamed or deleted files can't keep their old paths: close them, then reopen renamed ones.
  function dropTabs(prefix: string): string[] {
    const affected = openUnder(prefix);
    for (const tab of affected) {
      const pane = L.paneContaining(layout().root, tab);
      if (pane) setLayout((l) => L.closeTab(l, pane.id, tab));
      documents.remove(tab);
      void languageServers?.close(tab);
    }
    return affected;
  }

  function onRenamed(oldPath: string, newPath: string) {
    for (const tab of dropTabs(oldPath)) void openPath(newPath + tab.slice(oldPath.length));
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
  async function showQuickOpen(mode: "files" | "folders" = "files") {
    setPaletteMode(mode);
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
      setRecentFolders(await loadRecentFolders());
    } catch (err) {
      showError(isFsError(err) ? err.message : String(err));
    }
  }

  async function openRecent(folder: string): Promise<boolean> {
    if (!isTauri()) return (showError(DESKTOP_ONLY), false);
    if (workspace()?.root === folder) return true;
    try {
      setWorkspace(await openRecentFolder(folder));
      setSidebarOpen(true);
      setMessage(null);
      return true;
    } catch (err) {
      showError(isFsError(err) ? `${basename(folder)}: ${err.message}` : String(err));
      return false;
    } finally {
      setRecentFolders(await loadRecentFolders());
    }
  }

  // Like VS Code's Close Folder: unsaved files inside it ask first, then the window returns to Welcome.
  async function closeFolder() {
    const ws = workspace();
    if (!ws) return;
    if (!(await files.confirmDiscard(openUnder(ws.root)))) return;
    dropTabs(ws.root);
    if (isTauri()) await closeWorkspace();
    setWorkspace(null);
    setFileList(null);
    setMessage(null);
  }

  async function openRecentFile(file: RecentFile) {
    if (await openRecent(file.folder)) await openPath(file.path);
  }

  // Restore the last session: folder, open tabs, sidebar. Saving waits until this finishes,
  // so a half-restored state never overwrites the good one on disk. Until then the editor area
  // stays blank: drawing Welcome first and the folder a moment later would flash.
  let restored = false;
  const [ready, setReady] = createSignal(!isTauri());
  async function restoreSession() {
    if (!isTauri()) {
      restored = true;
      return;
    }
    const restoreStart = performance.now();
    try {
      const state = parseUiState(await loadUiState());
      setSidebarWidth(state.sidebarWidth);
      setSidebarView(state.sidebarView);
      setRecentFiles(state.recentFiles);
      setAgentKind(state.agentKind);
      setAgentStats(state.agentStats);
      setRecentFolders(await loadRecentFolders());
      if (state.lastFolder && (await openRecent(state.lastFolder))) {
        setSidebarOpen(state.sidebarOpen);
        // Read every tab at once, then add them in one batch: only the active file builds an editor.
        const order = [...state.openFiles.filter((p) => p !== state.activeFile), ...(state.activeFile ? [state.activeFile] : [])];
        const loaded = await Promise.all(order.map((path) => readTextFile(path).catch(() => null)));
        batch(() => {
          for (const file of loaded) if (file) show(file);
          for (const path of state.pinnedFiles) {
            const pane = L.paneContaining(layout().root, path);
            if (pane && !L.isPinned(pane, path)) setLayout((l) => L.togglePin(l, pane.id, path));
          }
        });
        setMessage(null);
      }
    } finally {
      restored = true;
      // Two frames: the restored layout paints first with transitions off, so nothing slides in.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          setReady(true);
          const marks = {
            pageStartUnix: Math.round(performance.timeOrigin),
            restoreStart: Math.round(restoreStart),
            restoreMs: Math.round(performance.now() - restoreStart),
            readyAt: Math.round(performance.now()),
          };
          void invoke("startup_ready", { marks }).catch(() => {});
        }),
      );
    }
  }
  void restoreSession();

  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  createEffect(() => {
    const state: UiState = {
      lastFolder: workspace()?.root ?? null,
      openFiles: L.panes(layout().root).flatMap((pane) => pane.tabs),
      pinnedFiles: L.panes(layout().root).flatMap((pane) => pane.pinned),
      activeFile: activePath(),
      recentFiles: recentFiles(),
      sidebarOpen: sidebarOpen(),
      sidebarWidth: sidebarWidth(),
      sidebarView: sidebarView(),
      agentKind: agentKind(),
      agentStats: agentStats(),
    };
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (restored && isTauri()) void saveUiState(JSON.stringify(state)).catch(() => {});
    }, 400);
  });

  const commands = new CommandRegistry();
  commands.register({ id: "file.open", title: "Open File…", run: openFileDialog });
  commands.register({ id: "folder.open", title: "Open Folder…", run: openFolder });
  commands.register({ id: "folder.close", title: "Close Folder", run: closeFolder });
  commands.register({ id: "sidebar.toggle", title: "Toggle Sidebar", run: () => void setSidebarOpen((open) => !open) });
  commands.register({ id: "sidebar.showFiles", title: "Show Explorer", run: () => showSidebarView("files") });
  commands.register({ id: "search.show", title: "Search in Folder", run: () => showSidebarView("search") });
  commands.register({ id: "quickOpen.show", title: "Go to File…", run: () => showQuickOpen() });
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
      if (pane.active !== null) void closeTab(pane.id, pane.active);
      else setLayout((l) => L.closePane(l, pane.id));
    },
  });
  commands.register({
    id: "file.save",
    title: "Save",
    run: async () => {
      const path = activePath();
      if (path !== null && (await files.save(path))) setMessage({ tone: "info", text: `Saved ${basename(path)}` });
    },
  });
  commands.register({
    id: "file.saveAll",
    title: "Save All",
    run: async () => {
      const count = documents.dirtyPaths().length;
      if (count > 0 && (await files.saveAll())) setMessage({ tone: "info", text: `Saved ${count} file${count === 1 ? "" : "s"}` });
    },
  });
  commands.register({
    id: "tab.pin",
    title: "Pin / Unpin Tab",
    run: () => {
      const pane = L.focusedPane(layout());
      if (pane.active !== null) setLayout((l) => L.togglePin(l, pane.id, pane.active!));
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
  commands.register({ id: "edit.find", title: "Find", run: onEditor((view) => (openFind(view, false), true)) });
  commands.register({ id: "edit.replace", title: "Replace", run: onEditor((view) => (openFind(view, true), true)) });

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

  const requestCreate = (isDir: boolean) => {
    if (!workspace()) return showError("Open a folder first to create files in it");
    setSidebarView("files");
    setSidebarOpen(true);
    setCreateRequest((prev) => ({ isDir, n: (prev?.n ?? 0) + 1 }));
  };
  commands.register({ id: "file.new", title: "New File…", run: () => requestCreate(false) });
  commands.register({ id: "folder.new", title: "New Folder…", run: () => requestCreate(true) });

  // Moves the explorer's selection when the explorer has focus, otherwise the active file.
  function startMoveToFolder(path?: string) {
    const ws = workspace();
    if (!ws) return showError("Open a folder first");
    const inTree = Boolean(document.activeElement?.closest(".filetree"));
    const source = path ?? (inTree ? treeSelection() : null) ?? activePath();
    if (!source || !isWithin(source, ws.root) || source === ws.root) return showError("Select a file or folder to move");
    if (!canChange(source)) return;
    setMoveSource(source);
    void showQuickOpen("folders");
  }
  commands.register({ id: "file.moveToFolder", title: "Move to Folder…", run: () => startMoveToFolder() });

  // Folders come from the file list (every ancestor of every file), so empty folders don't appear.
  const folderItems = (): QuickOpenItem[] => {
    const ws = workspace();
    const list = fileList();
    if (!ws || !list || list.root !== ws.root) return [];
    const source = moveSource();
    const separator = ws.root.includes("\\") ? "\\" : "/";
    const folders = new Set<string>();
    for (const rel of list.files) {
      const parts = rel.split(/[\\/]/);
      for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join(separator));
    }
    const items = [...folders]
      .map((rel) => ({ label: rel, path: joinPath(ws.root, rel) }))
      .filter((item) => !source || !isWithin(item.path, source));
    return [{ label: `${ws.name} (root)`, path: ws.root }, ...items];
  };

  async function moveTo(source: string, destDir: string) {
    try {
      const moved = await moveEntry(source, destDir);
      onRenamed(source, moved);
      setMessage({ tone: "info", text: `Moved ${basename(source)} to ${basename(destDir)}` });
    } catch (err) {
      showError(isFsError(err) ? err.message : String(err));
    }
  }

  // Shows the last count for this folder straight away, then recounts in the background.
  async function refreshInsights() {
    const ws = workspace();
    if (!ws || !isTauri()) return;
    setInsightsLoading(true);
    setInsightsError(null);
    try {
      const data = await projectInsights();
      if (workspace()?.root === ws.root) setInsights({ root: ws.root, data });
    } catch (err) {
      setInsightsError(isFsError(err) ? err.message : String(err));
    } finally {
      setInsightsLoading(false);
    }
  }
  commands.register({
    id: "insights.toggle",
    title: "Project Insights",
    run: () => {
      const open = !insightsOpen();
      setInsightsOpen(open);
      if (open) void refreshInsights();
    },
  });

  const agents = createAgentController({
    root: () => workspace()?.root ?? null,
    documents,
    status: setMessage,
    stats: agentStats,
    setStats: setAgentStats,
  });
  // A different folder means a different agent session: the old one would edit the wrong files.
  createEffect(on(() => workspace()?.root, () => agents.stop(), { defer: true }));
  onCleanup(() => agents.stop());

  // Settings: loaded once, applied live, saved on every change.
  if (isTauri()) {
    void loadSettings().then((text) => setSettings(parseSettings(text)));
    void availableAgents().then(setInstalledAgents);
  }
  createEffect(() => document.documentElement.style.setProperty("--text-code", `${settings().editorFontSize}px`));
  createEffect(() => setWordWrap(settings().wordWrap));
  const updateSettings = (patch: Partial<Settings>) => {
    const next = { ...settings(), ...patch };
    setSettings(next);
    if (isTauri()) void saveSettings(JSON.stringify(next)).catch(() => {});
  };

  const [editTick, setEditTick] = createSignal(0);
  documents.onEdited = () => setEditTick((n) => n + 1);
  let autoSaveTimer: ReturnType<typeof setTimeout> | undefined;
  createEffect(() => {
    editTick();
    clearTimeout(autoSaveTimer);
    if (settings().autoSave !== "afterDelay") return;
    autoSaveTimer = setTimeout(() => {
      if (documents.dirtyPaths().length > 0) void files.saveAll();
    }, AUTO_SAVE_DELAY_MS);
  });
  onCleanup(() => clearTimeout(autoSaveTimer));

  async function openSettings() {
    setSettingsOpen(true);
    if (!isTauri()) return;
    setSecrets(await secretStatus());
    setInstalledAgents(await availableAgents());
  }
  commands.register({ id: "settings.open", title: "Settings…", run: openSettings });

  async function saveKey(name: SecretName, value: string): Promise<boolean> {
    try {
      await setSecret(name, value);
      setSecrets(await secretStatus());
      // A running agent read its environment at start; restart it so the next task uses the key.
      agents.stop();
      setMessage({ tone: "info", text: "Key saved to the system credential store" });
      return true;
    } catch (err) {
      showError(isFsError(err) ? err.message : String(err));
      return false;
    }
  }

  async function removeKey(name: SecretName) {
    try {
      await clearSecret(name);
      setSecrets(await secretStatus());
      agents.stop();
    } catch (err) {
      showError(isFsError(err) ? err.message : String(err));
    }
  }

  // Offers only installed agents, starting with your default (or whatever is there).
  async function openAgentPrompt() {
    const installed = isTauri() ? await availableAgents() : installedAgents();
    setInstalledAgents(installed);
    if (!installed.some((a) => a.kind === agentKind())) {
      const preferred = installed.find((a) => a.kind === settings().defaultAgent) ?? installed[0];
      if (preferred) setAgentKind(preferred.kind);
    }
    setAgentPromptOpen(true);
  }
  commands.register({ id: "agent.ask", title: "Ask Agent…", run: openAgentPrompt });
  commands.register({
    id: "agent.review",
    title: "Review Agent Changes",
    run: () => {
      if (agents.changes().length === 0) setMessage({ tone: "info", text: "No agent changes to review" });
      else setReviewOpen(true);
    },
  });
  commands.register({ id: "agent.stop", title: "Stop Agent", run: () => agents.cancel() });

  const agentPill = createMemo((): { label: string; tone: "working" | "waiting" | "review" | "done" | "failed" } | null => {
    const state = agents.state();
    const pending = agents.changes().length;
    const name = agents.agentName();
    if (agents.permission()) return { label: `${name} · needs your OK`, tone: "waiting" };
    if (state && (state.status === "starting" || state.status === "working")) return { label: `${name} · working`, tone: "working" };
    if (pending > 0) return { label: `${pending} to review`, tone: "review" };
    if (state?.status === "failed") return { label: `${name} · failed`, tone: "failed" };
    if (state?.status === "done") return { label: `${name} · done`, tone: "done" };
    return null;
  });

  commands.register({ id: "commandPalette.show", title: "Show All Commands", run: () => void setPaletteMode("commands") });

  // Every command except the palette itself, with its shortcut, for Ctrl+Shift+P.
  const commandItems = (): QuickOpenItem[] =>
    commands
      .all()
      .filter((c) => c.id !== "commandPalette.show")
      .map((c) => {
        const hint = shortcutLabel(c.id);
        return hint ? { label: c.title, path: c.id, hint } : { label: c.title, path: c.id };
      })
      .sort((a, b) => a.label.localeCompare(b.label));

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

  if (isTauri()) {
    const win = getCurrentWindow();
    // Closing the window with unsaved work asks first, whether via our button, Alt+F4 or the taskbar.
    const stopClose = win.onCloseRequested(async (event) => {
      const unsaved = documents.dirtyPaths();
      if (unsaved.length === 0) return;
      event.preventDefault();
      if (await files.confirmDiscard(unsaved)) await win.destroy();
    });
    const stopFs = onFsChanged(({ files: changed }) => void files.reloadChanged(changed));
    onCleanup(() => {
      void stopClose.then((stop) => stop());
      void stopFs.then((stop) => stop());
    });
  }

  const onWindowFocus = () => void refreshKeyboardLayout();
  void refreshKeyboardLayout();
  window.addEventListener("focus", onWindowFocus);
  onCleanup(() => window.removeEventListener("focus", onWindowFocus));

  createEffect(() => {
    const parts = [activePath(), workspace()?.name].filter((p): p is string => Boolean(p));
    const title = [...parts.map((p, i) => (i === 0 && activePath() ? basename(p) : p)), "h3nd0"].join(" — ");
    const active = activePath();
    const marker = active !== null && dirty().has(active) ? "● " : "";
    if (isTauri()) void getCurrentWindow().setTitle(marker + title);
  });

  const workspaceApi: WorkspaceApi = {
    layout,
    documents,
    reveal,
    focusPane: (paneId) => setLayout((l) => L.focusPane(l, paneId)),
    activateTab: (paneId, path) => setLayout((l) => L.activateTab(l, paneId, path)),
    closeTab,
    togglePin: (paneId, path) => setLayout((l) => L.togglePin(l, paneId, path)),
    setRatio: (splitId, ratio) => setLayout((l) => L.setRatio(l, splitId, ratio)),
    reportCursor: setCursor,
    hasWorkspace: () => workspace() !== null,
    ready,
    isDirty: (path) => dirty().has(path),
    recentFolders,
    recentFiles,
    openRecentFolder: (path) => void openRecent(path),
    openRecentFile: (file) => void openRecentFile(file),
    runCommand: (id) => commands.run(id),
    commandTitle,
    commandShortcut: shortcutLabel,
  };

  return (
    <WorkspaceContext.Provider value={workspaceApi}>
      <div class="app" classList={{ "app--restoring": !ready(), "app--agent-card": agents.state() !== null }}>
        <TitleBar
          menus={APP_MENU}
          titleFor={commandTitle}
          shortcutFor={shortcutLabel}
          onRun={(id) => commands.run(id)}
          center={(() => {
            // Tabs always sit in the title bar; with splits they belong to the focused pane.
            const pane = L.focusedPane(layout());
            return pane.tabs.length > 0 ? <TabBar pane={pane} inTitleBar /> : undefined;
          })()}
        />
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
            ask={ask}
            canChange={canChange}
            onRenamed={onRenamed}
            onDeleted={(path) => void dropTabs(path)}
            onMoved={onRenamed}
            onSelect={setTreeSelection}
            onMoveToFolder={(path) => startMoveToFolder(path)}
            createRequest={createRequest()}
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
        <Show when={paletteMode()} keyed>
          {(mode) => (
          <QuickOpen
            mode={mode}
            items={mode === "files" ? quickOpenItems() : mode === "folders" ? folderItems() : commandItems()}
            {...(mode === "folders" ? { placeholder: `Move ${basename(moveSource() ?? "")} to…` } : {})}
            loading={indexing()}
            onPick={(item) => {
              if (mode === "files") void openPath(item.path);
              else if (mode === "folders") {
                const source = moveSource();
                if (source) void moveTo(source, item.path);
              } else commands.run(item.path);
            }}
            onClose={() => setPaletteMode(null)}
          />
          )}
        </Show>
        <Show when={insightsOpen()}>
          <InsightsPanel
            folder={workspace()?.name ?? null}
            insights={insights()?.root === workspace()?.root ? (insights()?.data ?? null) : null}
            loading={insightsLoading()}
            error={insightsError()}
            agents={agentStats()}
            onClose={() => setInsightsOpen(false)}
          />
        </Show>
        <Show when={agentPromptOpen()}>
          <AgentPrompt
            agents={installedAgents()}
            kind={agentKind()}
            onKind={setAgentKind}
            onSend={(text) => void agents.ask(agentKind(), text)}
            onClose={() => setAgentPromptOpen(false)}
          />
        </Show>
        <Show when={agents.state()}>
          {(state) => (
            <AgentCard
              agent={agents.agentName()}
              state={state()}
              changes={agents.changes().length}
              permission={agents.permission()?.request ?? null}
              onAnswer={agents.answerPermission}
              onStop={agents.cancel}
              onDismiss={agents.dismiss}
              onReview={() => setReviewOpen(true)}
            />
          )}
        </Show>
        <Show when={reviewOpen() && agents.changes().length > 0 && workspace()}>
          {(ws) => (
            <ReviewPanel
              root={ws().root}
              changes={agents.changes()}
              onAccept={(path, text) => void agents.accept(path, text)}
              onReject={agents.reject}
              onClose={() => setReviewOpen(false)}
            />
          )}
        </Show>
        <Show when={settingsOpen()}>
          <SettingsPanel
            settings={settings()}
            agents={installedAgents()}
            secrets={secrets()}
            onChange={updateSettings}
            onSaveSecret={saveKey}
            onClearSecret={removeKey}
            onClose={() => setSettingsOpen(false)}
          />
        </Show>
        <Show when={dialog()}>{(request) => <Dialog request={request()} />}</Show>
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
        <StatusBar
          language={language()}
          cursor={activePath() === null ? null : cursor()}
          message={message()}
          file={fileStatus()}
          agent={agentPill()}
          onAgent={() => (agents.changes().length > 0 ? setReviewOpen(true) : void openAgentPrompt())}
          insightsOpen={insightsOpen()}
          insightsHint={shortcutLabel("insights.toggle")}
          onToggleInsights={() => commands.run("insights.toggle")}
        />
      </div>
    </WorkspaceContext.Provider>
  );
}
