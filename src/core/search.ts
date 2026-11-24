import { Channel, invoke } from "@tauri-apps/api/core";

// Types mirror src-tauri/src/search.rs and workspace.rs. Keep them in sync.

export interface FileList {
  files: string[];
  truncated: boolean;
}

export interface SearchQuery {
  pattern: string;
  regex: boolean;
  caseSensitive: boolean;
  wholeWord: boolean;
}

export interface LineMatch {
  line: number;
  column: number;
  endColumn: number;
  preview: string;
  previewCut: boolean;
  ranges: [number, number][];
}

export interface FileMatches {
  path: string;
  rel: string;
  lines: LineMatch[];
}

export interface SearchSummary {
  files: number;
  matches: number;
  truncated: boolean;
  cancelled: boolean;
}

export type SearchEvent = ({ kind: "file" } & FileMatches) | ({ kind: "done" } & SearchSummary);

export function listFiles(): Promise<FileList> {
  return invoke<FileList>("list_files");
}

export function searchProject(query: SearchQuery, onEvent: (event: SearchEvent) => void): Promise<void> {
  const channel = new Channel<SearchEvent>();
  channel.onmessage = onEvent;
  return invoke("search_project", { query, onEvent: channel });
}

export function cancelSearch(): Promise<void> {
  return invoke("cancel_search");
}
