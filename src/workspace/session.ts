// What h3nd0 remembers between launches. Parsed defensively: an old or hand-edited file
// must never stop the app from starting, so anything unexpected falls back to a default.

export interface RecentFile {
  path: string;
  folder: string;
}

export interface UiState {
  lastFolder: string | null;
  openFiles: string[];
  pinnedFiles: string[];
  activeFile: string | null;
  recentFiles: RecentFile[];
  sidebarOpen: boolean;
  sidebarWidth: number;
  sidebarView: "files" | "search";
  agentKind: "claude" | "gemini";
  agentStats: Record<string, { runs: number; proposed: number; accepted: number; rejected: number }>;
}

export const MAX_RECENT_FILES = 10;

export const DEFAULT_UI_STATE: UiState = {
  lastFolder: null,
  openFiles: [],
  pinnedFiles: [],
  activeFile: null,
  recentFiles: [],
  sidebarOpen: true,
  sidebarWidth: 260,
  sidebarView: "files",
  agentKind: "claude",
  agentStats: {},
};

const isString = (v: unknown): v is string => typeof v === "string";

export function parseUiState(text: string | null): UiState {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = text ? JSON.parse(text) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) raw = parsed as Record<string, unknown>;
  } catch {
    return { ...DEFAULT_UI_STATE };
  }
  const d = DEFAULT_UI_STATE;
  const recent = Array.isArray(raw.recentFiles)
    ? raw.recentFiles.filter((r): r is RecentFile => !!r && isString((r as RecentFile).path) && isString((r as RecentFile).folder))
    : [];
  return {
    lastFolder: isString(raw.lastFolder) ? raw.lastFolder : d.lastFolder,
    openFiles: Array.isArray(raw.openFiles) ? raw.openFiles.filter(isString) : [],
    pinnedFiles: Array.isArray(raw.pinnedFiles) ? raw.pinnedFiles.filter(isString) : [],
    activeFile: isString(raw.activeFile) ? raw.activeFile : null,
    recentFiles: recent.slice(0, MAX_RECENT_FILES),
    sidebarOpen: typeof raw.sidebarOpen === "boolean" ? raw.sidebarOpen : d.sidebarOpen,
    sidebarWidth: typeof raw.sidebarWidth === "number" && raw.sidebarWidth >= 160 && raw.sidebarWidth <= 600 ? raw.sidebarWidth : d.sidebarWidth,
    sidebarView: raw.sidebarView === "search" ? "search" : "files",
    agentKind: raw.agentKind === "gemini" ? "gemini" : "claude",
    agentStats: parseStats(raw.agentStats),
  };
}

function parseStats(value: unknown): UiState["agentStats"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: UiState["agentStats"] = {};
  for (const [name, raw] of Object.entries(value as Record<string, unknown>)) {
    const r = raw as Record<string, unknown>;
    const n = (k: string) => (typeof r?.[k] === "number" && (r[k] as number) >= 0 ? (r[k] as number) : 0);
    out[name] = { runs: n("runs"), proposed: n("proposed"), accepted: n("accepted"), rejected: n("rejected") };
  }
  return out;
}

export function addRecentFile(list: readonly RecentFile[], entry: RecentFile): RecentFile[] {
  return [entry, ...list.filter((r) => r.path !== entry.path)].slice(0, MAX_RECENT_FILES);
}
