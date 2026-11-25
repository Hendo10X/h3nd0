import { describe, expect, it } from "vitest";
import type { DirEntry } from "../core/fs";
import { moveSelection, targetDir, visibleRows } from "./treeModel";

const dir = (path: string): DirEntry => ({ name: path.split("/").pop()!, path, isDir: true });
const file = (path: string): DirEntry => ({ name: path.split("/").pop()!, path, isDir: false });

const children = {
  "/r": [dir("/r/src"), file("/r/README.md")],
  "/r/src": [file("/r/src/a.ts"), file("/r/src/b.ts")],
};

const paths = (rows: ReturnType<typeof visibleRows>) =>
  rows.map((r) => (r.kind === "entry" ? `${"  ".repeat(r.depth)}${r.entry.name}` : `${"  ".repeat(r.depth)}<draft>`));

describe("visibleRows", () => {
  it("hides the children of collapsed folders", () => {
    expect(paths(visibleRows("/r", children, {}, null))).toEqual(["src", "README.md"]);
  });

  it("shows expanded children indented under their folder", () => {
    expect(paths(visibleRows("/r", children, { "/r/src": true }, null))).toEqual(["src", "  a.ts", "  b.ts", "README.md"]);
  });

  it("puts a draft row first inside its folder", () => {
    const rows = visibleRows("/r", children, { "/r/src": true }, { dir: "/r/src", isDir: false });
    expect(paths(rows)).toEqual(["src", "  <draft>", "  a.ts", "  b.ts", "README.md"]);
  });
});

describe("moveSelection", () => {
  const rows = visibleRows("/r", children, { "/r/src": true }, null);

  it("moves through visible rows and stops at the ends", () => {
    expect(moveSelection(rows, "/r/src", 1)).toBe("/r/src/a.ts");
    expect(moveSelection(rows, "/r/README.md", 1)).toBe("/r/README.md");
    expect(moveSelection(rows, "/r/src", -1)).toBe("/r/src");
  });

  it("starts at the first or last row when nothing is selected", () => {
    expect(moveSelection(rows, null, 1)).toBe("/r/src");
    expect(moveSelection(rows, null, -1)).toBe("/r/README.md");
  });
});

describe("targetDir", () => {
  const rows = visibleRows("/r", children, { "/r/src": true }, null);

  it("is the folder itself, the file's folder, or the root", () => {
    expect(targetDir(rows, "/r/src", "/r")).toBe("/r/src");
    expect(targetDir(rows, "/r/src/a.ts", "/r")).toBe("/r/src");
    expect(targetDir(rows, null, "/r")).toBe("/r");
  });
});
