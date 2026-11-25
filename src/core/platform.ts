export { isTauri } from "@tauri-apps/api/core";

export const isMac = navigator.userAgent.includes("Mac");

export function basename(path: string): string {
  return path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
}

export function joinPath(root: string, relative: string): string {
  const separator = root.includes("\\") ? "\\" : "/";
  return root.endsWith(separator) ? root + relative : root + separator + relative;
}

// True for the folder itself and anything inside it, but not a sibling that shares a prefix.
export function isWithin(path: string, folder: string): boolean {
  if (path === folder) return true;
  const separator = folder.includes("\\") ? "\\" : "/";
  const prefix = folder.endsWith(separator) ? folder : folder + separator;
  return path.startsWith(prefix);
}
