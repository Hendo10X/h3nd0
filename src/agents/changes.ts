import { diff } from "@codemirror/merge";

// An agent's edit, held back for review instead of written to disk.
export interface ProposedChange {
  path: string;
  // The file as it was before this agent run touched it ("" for a new file).
  original: string;
  proposed: string;
  isNew: boolean;
  agent: string;
}

export interface DiffStats {
  added: number;
  removed: number;
}

const lines = (text: string) => (text === "" ? [] : text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n"));

// Characters in the private-use area stand in for whole lines.
const FIRST_SYMBOL = 0xe000;
const MAX_SYMBOLS = 0xf8ff - FIRST_SYMBOL;

// Line counts, not character counts: each distinct line becomes one symbol and the symbol
// strings are diffed, so every changed symbol is exactly one changed line. (Diffing the raw
// text gives chunks like "\n  if (…)" that straddle line boundaries and miscount.)
export function diffStats(original: string, proposed: string): DiffStats {
  const symbols = new Map<string, string>();
  const encode = (list: string[]) =>
    list
      .map((line) => {
        let symbol = symbols.get(line);
        if (symbol === undefined) {
          symbol = String.fromCharCode(FIRST_SYMBOL + (symbols.size % MAX_SYMBOLS));
          symbols.set(line, symbol);
        }
        return symbol;
      })
      .join("");
  const a = encode(lines(original));
  const b = encode(lines(proposed));
  let added = 0;
  let removed = 0;
  // Plain diff: presentableDiff widens changes to word boundaries for display, which miscounts here.
  for (const change of diff(a, b)) {
    removed += change.toA - change.fromA;
    added += change.toB - change.fromB;
  }
  return { added, removed };
}

// Every write during a run lands here. Later writes to the same file update `proposed` but
// keep the first `original`, so the review always compares against what you had.
export class ChangeSet {
  private readonly changes = new Map<string, ProposedChange>();

  propose(path: string, original: string, proposed: string, isNew: boolean, agent: string): void {
    const existing = this.changes.get(path);
    if (existing) {
      if (existing.original === proposed) this.changes.delete(path);
      else existing.proposed = proposed;
      return;
    }
    if (original === proposed) return;
    this.changes.set(path, { path, original, proposed, isNew, agent });
  }

  // What the agent should see when it reads a file it already changed.
  overlay(path: string): string | undefined {
    return this.changes.get(path)?.proposed;
  }

  get(path: string): ProposedChange | undefined {
    return this.changes.get(path);
  }

  list(): ProposedChange[] {
    return [...this.changes.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  remove(path: string): void {
    this.changes.delete(path);
  }

  get size(): number {
    return this.changes.size;
  }
}
