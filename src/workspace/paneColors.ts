// Each pane keeps one colour for its whole life: the first is the app's blue, each new split
// takes the next. Keyed by pane id (not position), so closing a pane never recolours the others.
export const PANE_COLORS = [
  "var(--primary-accent)",
  "var(--syntax-keyword)",
  "var(--syntax-type)",
  "var(--syntax-number)",
  "var(--syntax-tag)",
  "var(--syntax-string)",
] as const;

export function paneColor(paneId: string): string {
  const n = Number(/(\d+)$/.exec(paneId)?.[1] ?? "1");
  return PANE_COLORS[(Math.max(1, n) - 1) % PANE_COLORS.length]!;
}
