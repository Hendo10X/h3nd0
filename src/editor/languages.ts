import type { Extension } from "@codemirror/state";

/** Files above this size open with highlighting off (PRD: "Large file mode"). */
export const LARGE_FILE_BYTES = 5 * 1024 * 1024;

export type LanguageId = "typescript" | "javascript" | "python" | "go" | "plain";

export interface Language {
  id: LanguageId;
  label: string;
  /** CSS variable holding this language's accent colour. */
  accentVar: string;
  /**
   * Dynamic import: each parser is its own chunk, fetched the first time a file of that
   * language opens. Opening only TypeScript never loads the Python or Go parsers.
   */
  load: () => Promise<Extension>;
}

const LANGUAGES: Record<LanguageId, Language> = {
  typescript: {
    id: "typescript",
    label: "TypeScript",
    accentVar: "--lang-typescript",
    load: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ typescript: true, jsx: true })),
  },
  javascript: {
    id: "javascript",
    label: "JavaScript",
    accentVar: "--lang-javascript",
    load: () => import("@codemirror/lang-javascript").then((m) => m.javascript({ jsx: true })),
  },
  python: {
    id: "python",
    label: "Python",
    accentVar: "--lang-python",
    load: () => import("@codemirror/lang-python").then((m) => m.python()),
  },
  go: {
    id: "go",
    label: "Go",
    accentVar: "--lang-go",
    load: () => import("@codemirror/lang-go").then((m) => m.go()),
  },
  plain: { id: "plain", label: "Plain Text", accentVar: "--lang-other", load: async () => [] },
};

const BY_EXTENSION: Record<string, LanguageId> = {
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  py: "python",
  pyi: "python",
  go: "go",
};

export function languageForPath(path: string): Language {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return LANGUAGES[BY_EXTENSION[ext] ?? "plain"];
}

/** The editor extension to use for a file, honouring large file mode. */
export async function syntaxFor(language: Language, sizeBytes: number): Promise<Extension> {
  return sizeBytes > LARGE_FILE_BYTES ? [] : language.load();
}
