import type { LanguageStat } from "../core/insights";

export interface Share {
  name: string;
  lines: number;
  files: number;
  share: number;
  color: string;
}

const KNOWN: Record<string, string> = {
  TypeScript: "var(--lang-typescript)",
  JavaScript: "var(--lang-javascript)",
  Python: "var(--lang-python)",
  Go: "var(--lang-go)",
  Rust: "var(--lang-rust)",
  JSON: "var(--lang-json)",
  CSS: "var(--lang-css)",
  HTML: "var(--lang-html)",
  Markdown: "var(--lang-markdown)",
  YAML: "var(--lang-yaml)",
};

const FALLBACK = [
  "var(--syntax-keyword)",
  "var(--syntax-type)",
  "var(--syntax-tag)",
  "var(--syntax-string)",
  "var(--syntax-special)",
  "var(--syntax-property)",
];

export const OTHER_COLOR = "#525252";

export function languageColor(name: string, index: number): string {
  if (name === "Other") return OTHER_COLOR;
  return KNOWN[name] ?? FALLBACK[index % FALLBACK.length]!;
}

// The biggest languages by lines, with everything past `top` (and "Other") folded into one slice.
export function languageShares(languages: readonly LanguageStat[], top = 6): Share[] {
  const total = languages.reduce((sum, l) => sum + l.lines, 0);
  if (total === 0) return [];
  const named = languages.filter((l) => l.name !== "Other");
  const shown = named.slice(0, top);
  const rest = [...named.slice(top), ...languages.filter((l) => l.name === "Other")];
  const shares: Share[] = shown.map((l, i) => ({
    name: l.name,
    lines: l.lines,
    files: l.files,
    share: l.lines / total,
    color: languageColor(l.name, i),
  }));
  const restLines = rest.reduce((sum, l) => sum + l.lines, 0);
  if (restLines > 0) {
    shares.push({
      name: "Other",
      lines: restLines,
      files: rest.reduce((sum, l) => sum + l.files, 0),
      share: restLines / total,
      color: OTHER_COLOR,
    });
  }
  return shares;
}

// 999 → "999", 12_345 → "12.3k", 4_200_000 → "4.2M": big numbers you can read at a glance.
export function compactNumber(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${trim(n / 1000)}k`;
  return `${trim(n / 1_000_000)}M`;
}

const trim = (value: number) => (value >= 100 ? Math.round(value).toString() : value.toFixed(1).replace(/\.0$/, ""));

export function percent(share: number): string {
  if (share > 0 && share < 0.01) return "<1%";
  return `${Math.round(share * 100)}%`;
}
