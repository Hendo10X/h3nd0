export type Indent = { kind: "tabs" } | { kind: "spaces"; size: number };

const SAMPLE_LINES = 2000;

// Guesses a file's indentation from how its lines start, the way editors label "Spaces: 2".
// Space sizes come from the change in indent between neighbouring lines, so a file indented
// 2, 4, 6 reads as 2 rather than as "mostly 4".
export function detectIndent(text: string, fallback: Indent = { kind: "spaces", size: 2 }): Indent {
  let tabs = 0;
  let spaces = 0;
  const deltas = new Map<number, number>();
  let previous = 0;

  const lines = text.split(/\r?\n/, SAMPLE_LINES);
  for (const line of lines) {
    if (line.trim() === "") continue;
    if (line.startsWith("\t")) {
      tabs++;
      previous = 0;
      continue;
    }
    const width = line.length - line.trimStart().length;
    if (width > 0 && line.startsWith(" ")) spaces++;
    const delta = Math.abs(width - previous);
    if (delta >= 2 && delta <= 8) deltas.set(delta, (deltas.get(delta) ?? 0) + 1);
    previous = width;
  }

  if (tabs === 0 && spaces === 0) return fallback;
  if (tabs > spaces) return { kind: "tabs" };
  let best = 0;
  let bestCount = 0;
  for (const [size, count] of deltas) {
    if (count > bestCount || (count === bestCount && size < best)) {
      best = size;
      bestCount = count;
    }
  }
  return best ? { kind: "spaces", size: best } : fallback;
}

export function formatIndent(indent: Indent): string {
  return indent.kind === "tabs" ? "Tabs" : `Spaces: ${indent.size}`;
}
