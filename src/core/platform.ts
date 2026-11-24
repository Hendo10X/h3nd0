export { isTauri } from "@tauri-apps/api/core";

export const isMac = navigator.userAgent.includes("Mac");

export function basename(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
}
