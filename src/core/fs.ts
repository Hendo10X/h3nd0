import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

// Types mirror src-tauri/src/fs.rs and workspace.rs. Keep them in sync.

export interface TextFile {
  path: string;
  text: string;
  sizeBytes: number;
}

export interface DirEntry {
  name: string;
  path: string;
  isDir: boolean;
}

export interface WorkspaceInfo {
  root: string;
  name: string;
}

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

export function pickFile(): Promise<TextFile | null> {
  return invoke<TextFile | null>("pick_file");
}

export function pickWorkspace(): Promise<WorkspaceInfo | null> {
  return invoke<WorkspaceInfo | null>("pick_workspace");
}

export function readTextFile(path: string): Promise<TextFile> {
  return invoke<TextFile>("read_text_file", { path });
}

export function listDir(path: string): Promise<DirEntry[]> {
  return invoke<DirEntry[]>("list_dir", { path });
}

export function onFsChanged(callback: (dirs: string[]) => void): Promise<UnlistenFn> {
  return listen<string[]>("fs-changed", (event) => callback(event.payload));
}
