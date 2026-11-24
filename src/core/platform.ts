export { isTauri } from "@tauri-apps/api/core";

export const isMac = navigator.userAgent.includes("Mac");

export function basename(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
}

export function joinPath(root: string, relative: string): string {
  const separator = root.includes("\\") ? "\\" : "/";
  return root.endsWith(separator) ? root + relative : root + separator + relative;
}
