import type { DirEntry } from "../core/fs";

export interface Draft {
  dir: string;
  isDir: boolean;
}

export type Row =
  | { kind: "entry"; entry: DirEntry; depth: number; parent: string }
  | { kind: "draft"; dir: string; isDir: boolean; depth: number };

// The tree as the rows you can see, top to bottom: what keyboard navigation moves through.
export function visibleRows(
  root: string,
  children: Readonly<Record<string, readonly DirEntry[] | undefined>>,
  expanded: Readonly<Record<string, boolean | undefined>>,
  draft: Draft | null,
): Row[] {
  const rows: Row[] = [];
  const walk = (dir: string, depth: number) => {
    if (draft?.dir === dir) rows.push({ kind: "draft", dir, isDir: draft.isDir, depth });
    for (const entry of children[dir] ?? []) {
      rows.push({ kind: "entry", entry, depth, parent: dir });
      if (entry.isDir && expanded[entry.path]) walk(entry.path, depth + 1);
    }
  };
  walk(root, 0);
  return rows;
}

const entryRows = (rows: readonly Row[]) => rows.filter((r): r is Extract<Row, { kind: "entry" }> => r.kind === "entry");

export function moveSelection(rows: readonly Row[], selected: string | null, delta: number): string | null {
  const entries = entryRows(rows);
  if (entries.length === 0) return null;
  const index = entries.findIndex((r) => r.entry.path === selected);
  if (index < 0) return entries[delta > 0 ? 0 : entries.length - 1]!.entry.path;
  const next = Math.min(entries.length - 1, Math.max(0, index + delta));
  return entries[next]!.entry.path;
}

export function rowFor(rows: readonly Row[], path: string | null) {
  return entryRows(rows).find((r) => r.entry.path === path);
}

// Where "New File" goes: inside the selected folder, beside the selected file, else the root.
export function targetDir(rows: readonly Row[], selected: string | null, root: string): string {
  const row = rowFor(rows, selected);
  if (!row) return root;
  return row.entry.isDir ? row.entry.path : row.parent;
}
