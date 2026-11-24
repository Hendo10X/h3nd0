import { createContext, useContext, type Accessor } from "solid-js";
import type { CursorInfo } from "../editor/Editor";
import type { Documents } from "./documents";
import type { Layout } from "./layout";

/** What workspace components need from the app. Provided once in App, read anywhere below it. */
export interface WorkspaceApi {
  layout: Accessor<Layout>;
  documents: Documents;
  focusPane(paneId: string): void;
  activateTab(paneId: string, path: string): void;
  closeTab(paneId: string, path: string): void;
  setRatio(splitId: string, ratio: number): void;
  reportCursor(cursor: CursorInfo): void;
}

export const WorkspaceContext = createContext<WorkspaceApi>();

export function useWorkspace(): WorkspaceApi {
  const api = useContext(WorkspaceContext);
  if (!api) throw new Error("useWorkspace() called outside <WorkspaceContext.Provider>");
  return api;
}
