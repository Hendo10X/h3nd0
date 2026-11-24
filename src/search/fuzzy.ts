export interface FuzzyMatch {
  score: number;
  positions: number[];
}

const MATCH = 16;
const BONUS_START = 10;
const BONUS_SEPARATOR = 9;
const BONUS_BOUNDARY = 8;
const BONUS_CAMEL = 7;
const BONUS_CONSECUTIVE = 6;
const BONUS_BASENAME = 3;
const GAP_OPEN = 3;
const GAP_EXTEND = 1;

const isSeparator = (c: string) => c === "/" || c === "\\";
const isBoundary = (c: string) => c === "_" || c === "-" || c === "." || c === " ";
const isLower = (c: string) => c >= "a" && c <= "z";
const isUpper = (c: string) => c >= "A" && c <= "Z";

function bonusAt(target: string, i: number): number {
  if (i === 0) return BONUS_START;
  const prev = target[i - 1]!;
  if (isSeparator(prev)) return BONUS_SEPARATOR;
  if (isBoundary(prev)) return BONUS_BOUNDARY;
  if (isLower(prev) && isUpper(target[i]!)) return BONUS_CAMEL;
  return 0;
}

const fold = (c: string) => (c === "\\" ? "/" : c.toLowerCase());

function isSubsequence(query: string, target: string): boolean {
  let qi = 0;
  for (let ti = 0; ti < target.length && qi < query.length; ti++) {
    if (fold(target[ti]!) === query[qi]) qi++;
  }
  return qi === query.length;
}

// Smith-Waterman style: best[i][j] is the best score with query[i] matched at target[j].
export function fuzzyMatch(rawQuery: string, target: string): FuzzyMatch | null {
  const query = rawQuery.replace(/\s+/g, "").split("").map(fold).join("");
  if (query === "") return { score: 0, positions: [] };
  if (!isSubsequence(query, target)) return null;

  const m = query.length;
  const n = target.length;
  const folded = target.split("").map(fold);
  const basenameStart = Math.max(target.lastIndexOf("/"), target.lastIndexOf("\\")) + 1;
  const bonus = Array.from({ length: n }, (_, j) => bonusAt(target, j) + (j >= basenameStart ? BONUS_BASENAME : 0));

  const best = new Float64Array(m * n).fill(-Infinity);
  const from = new Int32Array(m * n).fill(-1);

  for (let i = 0; i < m; i++) {
    let gapBest = -Infinity;
    let gapFrom = -1;
    for (let j = i; j < n; j++) {
      if (i > 0 && j >= 2) {
        const opened = best[(i - 1) * n + j - 2]! - GAP_OPEN;
        if (opened >= gapBest - GAP_EXTEND) {
          gapBest = opened;
          gapFrom = j - 2;
        } else {
          gapBest -= GAP_EXTEND;
        }
      }
      if (folded[j] !== query[i]) continue;

      const here = MATCH + bonus[j]!;
      if (i === 0) {
        best[j] = here;
        continue;
      }
      const diagonal = best[(i - 1) * n + j - 1]! + BONUS_CONSECUTIVE;
      const cell = i * n + j;
      if (diagonal >= gapBest) {
        best[cell] = here + diagonal;
        from[cell] = j - 1;
      } else {
        best[cell] = here + gapBest;
        from[cell] = gapFrom;
      }
    }
  }

  let end = -1;
  let score = -Infinity;
  for (let j = m - 1; j < n; j++) {
    const s = best[(m - 1) * n + j]!;
    if (s > score) {
      score = s;
      end = j;
    }
  }
  if (end < 0 || score === -Infinity) return null;

  const positions = new Array<number>(m);
  for (let i = m - 1, j = end; i >= 0; i--) {
    positions[i] = j;
    j = from[i * n + j]!;
  }
  return { score, positions };
}

export interface Ranked<T> {
  item: T;
  match: FuzzyMatch;
}

export function fuzzyFilter<T>(query: string, items: readonly T[], key: (item: T) => string, limit: number): Ranked<T>[] {
  const ranked: Ranked<T>[] = [];
  for (const item of items) {
    const match = fuzzyMatch(query, key(item));
    if (match) ranked.push({ item, match });
  }
  ranked.sort((a, b) => b.match.score - a.match.score || key(a.item).length - key(b.item).length);
  return ranked.slice(0, limit);
}
