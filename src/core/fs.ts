import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

/** Mirrors `TextFile` in src-tauri/src/fs.rs (serde renames snake_case → camelCase). */
export interface TextFile {
  /** Canonical path: one spelling per file, so paths can be compared as strings. */
  path: string;
  text: string;
  sizeBytes: number;
}

/** Mirrors `DirEntry` in src-tauri/src/fs.rs. */
export interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
}

/** Mirrors `WorkspaceInfo` in src-tauri/src/workspace.rs. */
export interface WorkspaceInfo {
  root: string;
  name: string;
}

/** Mirrors `FsError::kind()` in src-tauri/src/fs.rs. Keep the two lists in sync. */
export type FsErrorKind =
  | "notFound"
  | "permissionDenied"
  | "isDirectory"
  | "notADirectory"
  | "outsideWorkspace"
  | "tooLarge"
  | "binary"
  | "notUtf8"
  | "io";

export interface FsError {
  kind: FsErrorKind;
  message: string;
}

export function isFsError(value: unknown): value is FsError {
  return typeof value === "object" && value !== null && "kind" in value && "message" in value;
}

/** Native file picker, opened by Rust. Resolves null if the user cancels. */
export function pickFile(): Promise<TextFile | null> {
  return invoke<TextFile | null>("pick_file");
}

/** Native folder picker, opened by Rust. The picked folder becomes the workspace. */
export function pickWorkspace(): Promise<WorkspaceInfo | null> {
  return invoke<WorkspaceInfo | null>("pick_workspace");
}

/** Rejects with `outsideWorkspace` unless the path is in the workspace or was picked. */
export function readTextFile(path: string): Promise<TextFile> {
  return invoke<TextFile>("read_text_file", { path });
}

export function listDir(path: string): Promise<DirEntry[]> {
  return invoke<DirEntry[]>("list_dir", { path });
}

/** Called with the folders whose contents changed on disk. Returns an unsubscribe function. */
export function onFsChanged(callback: (dirs: string[]) => void): Promise<UnlistenFn> {
  return listen<string[]>("fs-changed", (event) => callback(event.payload));
}
