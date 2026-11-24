import { describe, expect, it } from "vitest";
import { fuzzyFilter, fuzzyMatch } from "./fuzzy";

const rank = (query: string, paths: string[]) => fuzzyFilter(query, paths, (p) => p, 10).map((r) => r.item);

describe("fuzzyMatch", () => {
  it("returns null when the query is not a subsequence", () => {
    expect(fuzzyMatch("xyz", "src/App.tsx")).toBeNull();
  });

  it("matches case-insensitively and ignores spaces", () => {
    expect(fuzzyMatch("APP tsx", "src/App.tsx")?.positions).toEqual([4, 5, 6, 8, 9, 10]);
  });

  it("prefers word starts over scattered letters", () => {
    expect(fuzzyMatch("lt", "layout.ts")?.positions).toEqual([0, 7]);
  });

  it("treats / and \\ as the same separator", () => {
    expect(fuzzyMatch("workspace/lay", "src\\workspace\\layout.ts")).not.toBeNull();
  });

  it("works with surrogate pairs in the path", () => {
    expect(fuzzyMatch("ab", "😀/a/b.ts")?.positions).toEqual([3, 5]);
  });
});

describe("fuzzyFilter", () => {
  it("ranks a basename hit above a scattered directory hit", () => {
    expect(rank("app", ["src/apps/x/p.ts", "src/App.tsx"])[0]).toBe("src/App.tsx");
  });

  it("ranks consecutive letters above gaps", () => {
    expect(rank("edit", ["src/e/d/i/t.ts", "src/editor/Editor.tsx"])[0]).toBe("src/editor/Editor.tsx");
  });

  it("breaks ties with the shorter path", () => {
    expect(rank("a", ["b/a", "a"])).toEqual(["a", "b/a"]);
  });

  it("respects the limit", () => {
    expect(fuzzyFilter("a", ["a1", "a2", "a3"], (p) => p, 2)).toHaveLength(2);
  });
});
