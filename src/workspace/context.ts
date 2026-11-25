import { createContext, useContext, type Accessor } from "solid-js";
import type { CursorInfo, RevealTarget } from "../editor/Editor";
import type { Documents } from "./documents";
import type { Layout } from "./layout";
import type { RecentFile } from "./session";

export interface WorkspaceApi {
  layout: Accessor<Layout>;
  documents: Documents;
  reveal: Accessor<RevealTarget | null>;
  focusPane(paneId: string): void;
  activateTab(paneId: string, path: string): void;
  closeTab(paneId: string, path: string): void;
  togglePin(paneId: string, path: string): void;
  setRatio(splitId: string, ratio: number): void;
  reportCursor(cursor: CursorInfo): void;
  hasWorkspace: Accessor<boolean>;
  // False while the last session is being restored, so nothing flashes before it appears.
  ready: Accessor<boolean>;
  isDirty(path: string): boolean;
  recentFolders: Accessor<string[]>;
  recentFiles: Accessor<RecentFile[]>;
  openRecentFolder(path: string): void;
  openRecentFile(file: RecentFile): void;
  runCommand(id: string): void;
  commandTitle(id: string): string;
  commandShortcut(id: string): string | null;
}

export const WorkspaceContext = createContext<WorkspaceApi>();

export function useWorkspace(): WorkspaceApi {
  const api = useContext(WorkspaceContext);
  if (!api) throw new Error("useWorkspace() called outside <WorkspaceContext.Provider>");
  return api;
}
