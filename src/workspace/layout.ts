/**
 * The editor layout as plain immutable data: a binary tree of splits whose leaves are panes.
 * Every function here is pure (same input → same output, no side effects), so the whole
 * model is unit-tested without a DOM. Panes hold file *paths*; the files themselves live in
 * the document registry (documents.ts).
 *
 * Invariant: a path is open in at most one pane. Opening a file that is already open
 * focuses its existing tab instead of creating a second, diverging copy.
 */

/** "row" = side by side (split right). "column" = stacked (split down). */
export type Direction = "row" | "column";

export interface Pane {
  kind: "pane";
  id: string;
  tabs: readonly string[];
  /** Always one of `tabs`, or null when the pane is empty. */
  active: string | null;
}

export interface Split {
  kind: "split";
  id: string;
  direction: Direction;
  /** Share of space given to `first`, between MIN_RATIO and 1 - MIN_RATIO. */
  ratio: number;
  first: LayoutNode;
  second: LayoutNode;
}

export type LayoutNode = Pane | Split;

export interface Layout {
  root: LayoutNode;
  /** Id of the pane that receives commands (open, close, split). */
  focused: string;
}

export const MIN_RATIO = 0.15;

export function createLayout(paneId: string, tabs: readonly string[] = []): Layout {
  return { root: { kind: "pane", id: paneId, tabs, active: tabs[0] ?? null }, focused: paneId };
}

// ── queries ───────────────────────────────────────────────────────────────

/** All panes, in visual order (left-to-right, top-to-bottom). */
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

// ── structural helpers ────────────────────────────────────────────────────

/**
 * Returns a new tree with pane `id` replaced by `fn(pane)`. Subtrees that don't contain the
 * pane are returned *as the same objects*. That structural sharing lets the UI skip work for
 * the parts that didn't change.
 */
function replacePane(node: LayoutNode, id: string, fn: (pane: Pane) => LayoutNode): LayoutNode {
  if (node.kind === "pane") return node.id === id ? fn(node) : node;
  const first = replacePane(node.first, id, fn);
  const second = replacePane(node.second, id, fn);
  return first === node.first && second === node.second ? node : { ...node, first, second };
}

/** Removes pane `id`; its parent split collapses into the sibling. Returns null if `node` is that pane. */
function removePane(node: LayoutNode, id: string): LayoutNode | null {
  if (node.kind === "pane") return node.id === id ? null : node;
  const first = removePane(node.first, id);
  if (first === null) return node.second;
  const second = removePane(node.second, id);
  if (second === null) return node.first;
  return first === node.first && second === node.second ? node : { ...node, first, second };
}

// ── commands ──────────────────────────────────────────────────────────────

export function focusPane(layout: Layout, paneId: string): Layout {
  if (layout.focused === paneId || !findPane(layout.root, paneId)) return layout;
  return { ...layout, focused: paneId };
}

/** Opens `path` in the focused pane, right after the active tab, or focuses it where it's already open. */
export function openPath(layout: Layout, path: string): Layout {
  const existing = paneContaining(layout.root, path);
  if (existing) return activateTab(layout, existing.id, path);

  const root = replacePane(layout.root, layout.focused, (pane) => {
    const at = pane.active === null ? pane.tabs.length : pane.tabs.indexOf(pane.active) + 1;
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

/** Moves the focused pane's active tab by `delta`, wrapping around. */
export function cycleTab(layout: Layout, delta: number): Layout {
  const pane = focusedPane(layout);
  if (pane.active === null || pane.tabs.length < 2) return layout;
  const n = pane.tabs.length;
  const next = pane.tabs[(((pane.tabs.indexOf(pane.active) + delta) % n) + n) % n];
  return next === undefined ? layout : activateTab(layout, pane.id, next);
}

/**
 * Closes one tab. The next active tab is the right-hand neighbour (else the left), as in
 * VS Code. Closing the last tab of a pane removes the pane, unless it's the only one.
 */
export function closeTab(layout: Layout, paneId: string, path: string): Layout {
  const pane = findPane(layout.root, paneId);
  if (!pane || !pane.tabs.includes(path)) return layout;

  const index = pane.tabs.indexOf(path);
  const tabs = pane.tabs.filter((t) => t !== path);
  if (tabs.length === 0 && layout.root.kind === "split") return closePane(layout, paneId);

  const active = pane.active !== path ? pane.active : (tabs[index] ?? tabs[index - 1] ?? null);
  return { ...layout, root: replacePane(layout.root, paneId, (p) => ({ ...p, tabs, active })) };
}

/** Removes a whole pane. The last remaining pane can't be closed. */
export function closePane(layout: Layout, paneId: string): Layout {
  const root = removePane(layout.root, paneId);
  if (root === null || root === layout.root) return layout;
  const focused = layout.focused === paneId ? (panes(root)[0]?.id ?? layout.focused) : layout.focused;
  return { root, focused };
}

/** Splits the focused pane in two; the new, empty pane takes focus. */
export function splitFocused(layout: Layout, direction: Direction, newPaneId: string): Layout {
  const root = replacePane(layout.root, layout.focused, (pane) => ({
    kind: "split",
    id: `split:${newPaneId}`,
    direction,
    ratio: 0.5,
    first: pane,
    second: { kind: "pane", id: newPaneId, tabs: [], active: null },
  }));
  return { root, focused: newPaneId };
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
