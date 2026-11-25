// Immutable layout tree. Invariant: a path is open in at most one pane.
// TODO: synced views of one file in two panes (Beta).

export type Direction = "row" | "column";

export interface Pane {
  kind: "pane";
  id: string;
  // Pinned tabs always form the front of `tabs`, in pin order.
  tabs: readonly string[];
  pinned: readonly string[];
  active: string | null;
}

export interface Split {
  kind: "split";
  id: string;
  direction: Direction;
  ratio: number;
  first: LayoutNode;
  second: LayoutNode;
}

export type LayoutNode = Pane | Split;

export interface Layout {
  root: LayoutNode;
  focused: string;
}

export const MIN_RATIO = 0.15;

export function createLayout(paneId: string, tabs: readonly string[] = []): Layout {
  return { root: { kind: "pane", id: paneId, tabs, pinned: [], active: tabs[0] ?? null }, focused: paneId };
}

export function panes(node: LayoutNode): Pane[] {
  return node.kind === "pane" ? [node] : [...panes(node.first), ...panes(node.second)];
}

export function findPane(node: LayoutNode, id: string): Pane | undefined {
  return panes(node).find((p) => p.id === id);
}

export function paneContaining(node: LayoutNode, path: string): Pane | undefined {
  return panes(node).find((p) => p.tabs.includes(path));
}

export function focusedPane(layout: Layout): Pane {
  const pane = findPane(layout.root, layout.focused);
  if (!pane) throw new Error(`Layout invariant broken: focused pane ${layout.focused} not in tree`);
  return pane;
}

function replacePane(node: LayoutNode, id: string, fn: (pane: Pane) => LayoutNode): LayoutNode {
  if (node.kind === "pane") return node.id === id ? fn(node) : node;
  const first = replacePane(node.first, id, fn);
  const second = replacePane(node.second, id, fn);
  return first === node.first && second === node.second ? node : { ...node, first, second };
}

function removePane(node: LayoutNode, id: string): LayoutNode | null {
  if (node.kind === "pane") return node.id === id ? null : node;
  const first = removePane(node.first, id);
  if (first === null) return node.second;
  const second = removePane(node.second, id);
  if (second === null) return node.first;
  return first === node.first && second === node.second ? node : { ...node, first, second };
}

export function focusPane(layout: Layout, paneId: string): Layout {
  if (layout.focused === paneId || !findPane(layout.root, paneId)) return layout;
  return { ...layout, focused: paneId };
}

export function openPath(layout: Layout, path: string): Layout {
  const existing = paneContaining(layout.root, path);
  if (existing) return activateTab(layout, existing.id, path);

  const root = replacePane(layout.root, layout.focused, (pane) => {
    // New tabs open after the active one, but never inside the pinned group.
    const afterActive = pane.active === null ? pane.tabs.length : pane.tabs.indexOf(pane.active) + 1;
    const at = Math.max(afterActive, pane.pinned.length);
    return { ...pane, tabs: [...pane.tabs.slice(0, at), path, ...pane.tabs.slice(at)], active: path };
  });
  return { ...layout, root };
}

export function activateTab(layout: Layout, paneId: string, path: string): Layout {
  const pane = findPane(layout.root, paneId);
  if (!pane || !pane.tabs.includes(path)) return layout;
  if (pane.active === path && layout.focused === paneId) return layout;
  return { root: replacePane(layout.root, paneId, (p) => ({ ...p, active: path })), focused: paneId };
}

export function cycleTab(layout: Layout, delta: number): Layout {
  const pane = focusedPane(layout);
  if (pane.active === null || pane.tabs.length < 2) return layout;
  const n = pane.tabs.length;
  const next = pane.tabs[(((pane.tabs.indexOf(pane.active) + delta) % n) + n) % n];
  return next === undefined ? layout : activateTab(layout, pane.id, next);
}

export function closeTab(layout: Layout, paneId: string, path: string): Layout {
  const pane = findPane(layout.root, paneId);
  if (!pane || !pane.tabs.includes(path)) return layout;

  const index = pane.tabs.indexOf(path);
  const tabs = pane.tabs.filter((t) => t !== path);
  if (tabs.length === 0 && layout.root.kind === "split") return closePane(layout, paneId);

  const active = pane.active !== path ? pane.active : (tabs[index] ?? tabs[index - 1] ?? null);
  const pinned = pane.pinned.filter((t) => t !== path);
  return { ...layout, root: replacePane(layout.root, paneId, (p) => ({ ...p, tabs, pinned, active })) };
}

export function closePane(layout: Layout, paneId: string): Layout {
  const root = removePane(layout.root, paneId);
  if (root === null || root === layout.root) return layout;
  const focused = layout.focused === paneId ? (panes(root)[0]?.id ?? layout.focused) : layout.focused;
  return { root, focused };
}

export function splitFocused(layout: Layout, direction: Direction, newPaneId: string): Layout {
  const root = replacePane(layout.root, layout.focused, (pane) => ({
    kind: "split",
    id: `split:${newPaneId}`,
    direction,
    ratio: 0.5,
    first: pane,
    second: { kind: "pane", id: newPaneId, tabs: [], pinned: [], active: null },
  }));
  return { root, focused: newPaneId };
}

export function isPinned(pane: Pane, path: string): boolean {
  return pane.pinned.includes(path);
}

// Pinning moves the tab to the end of the pinned group; unpinning moves it just after it.
export function togglePin(layout: Layout, paneId: string, path: string): Layout {
  const pane = findPane(layout.root, paneId);
  if (!pane || !pane.tabs.includes(path)) return layout;
  const rest = pane.tabs.filter((t) => t !== path);
  const pinned = isPinned(pane, path) ? pane.pinned.filter((t) => t !== path) : [...pane.pinned, path];
  const at = isPinned(pane, path) ? pinned.length : pinned.length - 1;
  const tabs = [...rest.slice(0, at), path, ...rest.slice(at)];
  return { ...layout, root: replacePane(layout.root, paneId, (p) => ({ ...p, tabs, pinned })) };
}

export function setRatio(layout: Layout, splitId: string, ratio: number): Layout {
  const clamped = Math.min(1 - MIN_RATIO, Math.max(MIN_RATIO, ratio));
  const update = (node: LayoutNode): LayoutNode => {
    if (node.kind === "pane") return node;
    if (node.id === splitId) return node.ratio === clamped ? node : { ...node, ratio: clamped };
    const first = update(node.first);
    const second = update(node.second);
    return first === node.first && second === node.second ? node : { ...node, first, second };
  };
  const root = update(layout.root);
  return root === layout.root ? layout : { ...layout, root };
}
