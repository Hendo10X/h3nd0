export { isTauri } from "@tauri-apps/api/core";

export const isMac = navigator.userAgent.includes("Mac");

/** The platform's primary shortcut modifier: Cmd on macOS, Ctrl elsewhere. */
export function hasModKey(event: KeyboardEvent): boolean {
  return isMac ? event.metaKey : event.ctrlKey;
}

export function basename(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
}
