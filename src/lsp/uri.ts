// LSP identifies files by file:// URIs. Windows drive letters are upper-cased on the way back
// so they match the canonical paths Rust gives us ("D:\…"); servers often send "d%3A".

const isWindowsPath = (path: string) => /^[a-zA-Z]:[\\/]/.test(path);

export function pathToUri(path: string): string {
  const forward = path.replace(/\\/g, "/");
  const segments = forward.split("/").map((segment, i) =>
    i === 0 && /^[a-zA-Z]:$/.test(segment) ? segment.toUpperCase() : encodeURIComponent(segment),
  );
  const joined = segments.join("/");
  return isWindowsPath(path) ? `file:///${joined}` : `file://${joined}`;
}

export function uriToPath(uri: string): string {
  const raw = decodeURIComponent(uri.replace(/^file:\/\//, ""));
  const windows = /^\/[a-zA-Z]:/.test(raw);
  if (!windows) return raw;
  const path = raw.slice(1).replace(/\//g, "\\");
  return path[0]!.toUpperCase() + path.slice(1);
}
