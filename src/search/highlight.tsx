import type { JSX } from "solid-js";

// Splits text into plain and <mark> runs. Ranges are [start, end) offsets into text.
export function highlight(text: string, ranges: readonly (readonly [number, number])[]): JSX.Element[] {
  const out: JSX.Element[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) out.push(text.slice(at, start));
    if (end > start) out.push(<mark>{text.slice(Math.max(start, at), end)}</mark>);
    at = Math.max(at, end);
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

export function positionsToRanges(positions: readonly number[], offset: number, length: number): [number, number][] {
  const ranges: [number, number][] = [];
  for (const raw of positions) {
    const p = raw - offset;
    if (p < 0 || p >= length) continue;
    const last = ranges[ranges.length - 1];
    if (last && last[1] === p) last[1] = p + 1;
    else ranges.push([p, p + 1]);
  }
  return ranges;
}
