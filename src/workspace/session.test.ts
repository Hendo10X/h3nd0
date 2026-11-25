import { describe, expect, it } from "vitest";
import { DEFAULT_UI_STATE, MAX_RECENT_FILES, addRecentFile, parseUiState } from "./session";

describe("parseUiState", () => {
  it("falls back to defaults for missing, broken, or non-object input", () => {
    expect(parseUiState(null)).toEqual(DEFAULT_UI_STATE);
    expect(parseUiState("{not json")).toEqual(DEFAULT_UI_STATE);
    expect(parseUiState("[1,2]")).toEqual(DEFAULT_UI_STATE);
  });

  it("keeps valid fields and drops wrong-typed ones", () => {
    const state = parseUiState(
      JSON.stringify({
        lastFolder: "/p",
        openFiles: ["/p/a.ts", 42],
        sidebarWidth: 9999,
        sidebarView: "search",
        recentFiles: [{ path: "/p/a.ts", folder: "/p" }, { path: 1 }],
      }),
    );
    expect(state.lastFolder).toBe("/p");
    expect(state.openFiles).toEqual(["/p/a.ts"]);
    expect(state.sidebarWidth).toBe(DEFAULT_UI_STATE.sidebarWidth);
    expect(state.sidebarView).toBe("search");
    expect(state.recentFiles).toEqual([{ path: "/p/a.ts", folder: "/p" }]);
  });
});

describe("addRecentFile", () => {
  it("moves a reopened file to the front without duplicating it", () => {
    const list = [{ path: "/a", folder: "/" }, { path: "/b", folder: "/" }];
    expect(addRecentFile(list, { path: "/b", folder: "/" }).map((r) => r.path)).toEqual(["/b", "/a"]);
  });

  it("keeps at most the limit", () => {
    let list: { path: string; folder: string }[] = [];
    for (let i = 0; i < 20; i++) list = addRecentFile(list, { path: `/f${i}`, folder: "/" });
    expect(list).toHaveLength(MAX_RECENT_FILES);
    expect(list[0]!.path).toBe("/f19");
  });
});
