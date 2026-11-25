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

export const FS_ERROR_KINDS = [
  "notFound",
  "permissionDenied",
  "isDirectory",
  "notADirectory",
  "outsideWorkspace",
  "tooLarge",
  "binary",
  "notUtf8",
  "invalidPattern",
  "noWorkspace",
  "terminalClosed",
  "serverStopped",
  "invalidName",
  "alreadyExists",
  "isWorkspaceRoot",
  "moveIntoSelf",
  "io",
] as const;

export type FsErrorKind = (typeof FS_ERROR_KINDS)[number];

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

export function writeTextFile(path: string, text: string): Promise<number> {
  return invoke<number>("write_text_file", { path, text });
}

export function createEntry(dir: string, name: string, isDir: boolean): Promise<string> {
  return invoke<string>("create_entry", { dir, name, isDir });
}

export function renameEntry(path: string, newName: string): Promise<string> {
  return invoke<string>("rename_entry", { path, newName });
}

export function moveEntry(path: string, destDir: string): Promise<string> {
  return invoke<string>("move_entry", { path, destDir });
}

export function closeWorkspace(): Promise<void> {
  return invoke("close_workspace");
}

export function recentFolders(): Promise<string[]> {
  return invoke<string[]>("recent_folders");
}

export function openRecentFolder(path: string): Promise<WorkspaceInfo> {
  return invoke<WorkspaceInfo>("open_recent_folder", { path });
}

export function loadUiState(): Promise<string | null> {
  return invoke<string | null>("load_ui_state");
}

export function saveUiState(text: string): Promise<void> {
  return invoke("save_ui_state", { text });
}

export function trashEntry(path: string): Promise<void> {
  return invoke("trash_entry", { path });
}

export interface FsChanged {
  dirs: string[];
  files: string[];
}

export function onFsChanged(callback: (change: FsChanged) => void): Promise<UnlistenFn> {
  return listen<FsChanged>("fs-changed", (event) => callback(event.payload));
}
