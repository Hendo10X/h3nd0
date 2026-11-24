// 5×7 bitmap glyphs; "#" is a lit pixel. The 0 is slashed, the way coders tell it from O.
export const GLYPHS: Record<string, readonly string[]> = {
  h: ["#....", "#....", "#.##.", "##..#", "#...#", "#...#", "#...#"],
  "3": ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
  n: [".....", ".....", "#.##.", "##..#", "#...#", "#...#", "#...#"],
  d: ["....#", "....#", ".##.#", "#..##", "#...#", "#...#", ".####"],
  "0": [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
};

const GLYPH_WIDTH = 5;
const GLYPH_HEIGHT = 7;
const GAP = 1;

export function pixels(text: string): [number, number][] {
  const lit: [number, number][] = [];
  [...text].forEach((char, i) => {
    const rows = GLYPHS[char];
    if (!rows) return;
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) if (row[x] === "#") lit.push([i * (GLYPH_WIDTH + GAP) + x, y]);
    });
  });
  return lit;
}

export function PixelWordmark(props: { text: string; pixel: number; class?: string }) {
  const columns = () => props.text.length * (GLYPH_WIDTH + GAP) - GAP;
  return (
    <svg
      class={props.class}
      width={columns() * props.pixel}
      height={GLYPH_HEIGHT * props.pixel}
      viewBox={`0 0 ${columns()} ${GLYPH_HEIGHT}`}
      shape-rendering="crispEdges"
      role="img"
      aria-label={props.text}
    >
      {pixels(props.text).map(([x, y]) => (
        <rect x={x} y={y} width="1" height="1" fill="currentColor" />
      ))}
    </svg>
  );
}
