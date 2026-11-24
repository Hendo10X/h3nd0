import { invoke } from "@tauri-apps/api/core";

/** Mirrors `TextFile` in src-tauri/src/fs.rs (serde renames snake_case → camelCase). */
export interface TextFile {
  path: string;
  text: string;
  sizeBytes: number;
}

/** Mirrors `FsError::kind()` in src-tauri/src/fs.rs. Keep the two lists in sync. */
export type FsErrorKind = "notFound" | "permissionDenied" | "isDirectory" | "tooLarge" | "binary" | "notUtf8" | "io";

export interface FsError {
  kind: FsErrorKind;
  message: string;
}

export function isFsError(value: unknown): value is FsError {
  return typeof value === "object" && value !== null && "kind" in value && "message" in value;
}

/** Rejects with an `FsError` when the Rust side returns `Err`. */
export function readTextFile(path: string): Promise<TextFile> {
  return invoke<TextFile>("read_text_file", { path });
}
