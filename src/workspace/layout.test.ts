import { describe, expect, it } from "vitest";
import * as L from "./layout";
import {
  closePane,
  closeTab,
  createLayout,
  cycleTab,
  focusedPane,
  openPath,
  panes,
  setRatio,
  splitFocused,
  type Layout,
  type Split,
} from "./layout";

const tabsOf = (layout: Layout) => panes(layout.root).map((p) => p.tabs);

describe("openPath", () => {
  it("opens a new tab right after the active one and activates it", () => {
    let layout = createLayout("p1", ["a", "b", "c"]); // active: a
    layout = openPath(layout, "x");
    expect(focusedPane(layout).tabs).toEqual(["a", "x", "b", "c"]);
    expect(focusedPane(layout).active).toBe("x");
  });

  it("focuses the existing tab instead of opening a duplicate", () => {
    let layout = createLayout("p1", ["a"]);
    layout = splitFocused(layout, "row", "p2");
    layout = openPath(layout, "a");
    expect(tabsOf(layout)).toEqual([["a"], []]);
    expect(layout.focused).toBe("p1");
  });

  it("opens into an empty pane", () => {
    const layout = openPath(createLayout("p1"), "a");
    expect(focusedPane(layout)).toMatchObject({ tabs: ["a"], active: "a" });
  });
});

describe("closeTab", () => {
  it("activates the right-hand neighbour, else the left", () => {
    let layout = createLayout("p1", ["a", "b", "c"]);
    layout = openPath(layout, "b"); // activate b
    layout = closeTab(layout, "p1", "b");
    expect(focusedPane(layout).active).toBe("c");
    layout = closeTab(layout, "p1", "c");
    expect(focusedPane(layout).active).toBe("a");
  });

  it("keeps the active tab when closing a background tab", () => {
    let layout = createLayout("p1", ["a", "b"]);
    layout = closeTab(layout, "p1", "b");
    expect(focusedPane(layout)).toMatchObject({ tabs: ["a"], active: "a" });
  });

  it("leaves the only pane empty rather than removing it", () => {
    const layout = closeTab(createLayout("p1", ["a"]), "p1", "a");
    expect(layout.root).toMatchObject({ kind: "pane", tabs: [], active: null });
  });

  it("removes a split pane when its last tab closes and collapses the split", () => {
    let layout = createLayout("p1", ["a"]);
    layout = splitFocused(layout, "row", "p2");
    layout = openPath(layout, "b");
    layout = closeTab(layout, "p2", "b");
    expect(layout.root).toMatchObject({ kind: "pane", id: "p1" });
    expect(layout.focused).toBe("p1");
  });
});

describe("splitFocused", () => {
  it("puts the focused pane first and focuses a new empty pane", () => {
    const layout = splitFocused(createLayout("p1", ["a"]), "column", "p2");
    const root = layout.root as Split;
    expect(root).toMatchObject({ kind: "split", direction: "column", ratio: 0.5 });
    expect(root.first).toMatchObject({ id: "p1", tabs: ["a"] });
    expect(root.second).toMatchObject({ id: "p2", tabs: [] });
    expect(layout.focused).toBe("p2");
  });

  it("nests: splitting a pane inside a split only touches that branch", () => {
    let layout = createLayout("p1", ["a"]);
    layout = splitFocused(layout, "row", "p2"); // p1 | p2, focus p2
    const before = (layout.root as Split).first;
    layout = splitFocused(layout, "column", "p3"); // p1 | (p2 / p3)
    expect(panes(layout.root).map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    // Structural sharing: the untouched branch is the very same object.
    expect((layout.root as Split).first).toBe(before);
  });
});

describe("closePane", () => {
  it("never removes the last pane", () => {
    const layout = createLayout("p1");
    expect(closePane(layout, "p1")).toBe(layout);
  });

  it("moves focus to a remaining pane when the focused one closes", () => {
    let layout = splitFocused(createLayout("p1"), "row", "p2");
    layout = closePane(layout, "p2");
    expect(layout).toMatchObject({ focused: "p1", root: { kind: "pane", id: "p1" } });
  });
});

describe("cycleTab", () => {
  it("wraps around in both directions", () => {
    let layout = createLayout("p1", ["a", "b", "c"]);
    layout = cycleTab(layout, -1);
    expect(focusedPane(layout).active).toBe("c");
    layout = cycleTab(layout, 1);
    expect(focusedPane(layout).active).toBe("a");
  });
});

describe("setRatio", () => {
  it("clamps so a pane can't be dragged to nothing", () => {
    let layout = splitFocused(createLayout("p1"), "row", "p2");
    const id = (layout.root as Split).id;
    layout = setRatio(layout, id, 0.01);
    expect((layout.root as Split).ratio).toBe(0.15);
    layout = setRatio(layout, id, 2);
    expect((layout.root as Split).ratio).toBe(0.85);
  });

  it("returns the same object when nothing changes", () => {
    const layout = createLayout("p1");
    expect(setRatio(layout, "missing", 0.5)).toBe(layout);
  });
});

describe("pinning", () => {
  const open = (paths: string[]) => paths.reduce((l, p) => L.openPath(l, p), L.createLayout("p1"));

  it("moves a pinned tab to the front and keeps pin order", () => {
    let l = open(["a", "b", "c"]);
    l = L.togglePin(l, "p1", "c");
    l = L.togglePin(l, "p1", "b");
    expect(L.focusedPane(l).tabs).toEqual(["c", "b", "a"]);
    expect(L.focusedPane(l).pinned).toEqual(["c", "b"]);
  });

  it("unpinning puts the tab just after the remaining pinned ones", () => {
    let l = open(["a", "b", "c"]);
    l = L.togglePin(l, "p1", "b");
    l = L.togglePin(l, "p1", "c");
    l = L.togglePin(l, "p1", "b");
    expect(L.focusedPane(l).tabs).toEqual(["c", "b", "a"]);
    expect(L.focusedPane(l).pinned).toEqual(["c"]);
  });

  it("never opens new tabs inside the pinned group", () => {
    let l = open(["a", "b"]);
    l = L.togglePin(l, "p1", "b");
    l = L.activateTab(l, "p1", "b");
    l = L.openPath(l, "new");
    expect(L.focusedPane(l).tabs).toEqual(["b", "new", "a"]);
  });

  it("closing a pinned tab forgets the pin", () => {
    let l = open(["a", "b"]);
    l = L.togglePin(l, "p1", "a");
    l = L.closeTab(l, "p1", "a");
    expect(L.focusedPane(l).pinned).toEqual([]);
  });
});
