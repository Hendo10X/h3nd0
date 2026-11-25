import type { Extension } from "@codemirror/state";
import { LanguageDescription, type LanguageSupport } from "@codemirror/language";

export const LARGE_FILE_BYTES = 5 * 1024 * 1024;

export type LanguageId =
  | "typescript"
  | "javascript"
  | "python"
  | "go"
  | "rust"
  | "json"
  | "css"
  | "html"
  | "markdown"
  | "yaml"
  | "plain";

export interface Language {
  id: LanguageId;
  label: string;
  accentVar: string;
  load: () => Promise<LanguageSupport | null>;
}

// Every parser is a dynamic import, so each one downloads only when a file needs it.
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
  rust: {
    id: "rust",
    label: "Rust",
    accentVar: "--lang-rust",
    load: () => import("@codemirror/lang-rust").then((m) => m.rust()),
  },
  json: {
    id: "json",
    label: "JSON",
    accentVar: "--lang-json",
    load: () => import("@codemirror/lang-json").then((m) => m.json()),
  },
  css: {
    id: "css",
    label: "CSS",
    accentVar: "--lang-css",
    load: () => import("@codemirror/lang-css").then((m) => m.css()),
  },
  html: {
    id: "html",
    label: "HTML",
    accentVar: "--lang-html",
    load: () => import("@codemirror/lang-html").then((m) => m.html()),
  },
  markdown: {
    id: "markdown",
    label: "Markdown",
    accentVar: "--lang-markdown",
    load: () => import("@codemirror/lang-markdown").then((m) => m.markdown({ codeLanguages: fencedLanguages })),
  },
  yaml: {
    id: "yaml",
    label: "YAML",
    accentVar: "--lang-yaml",
    load: () => import("@codemirror/lang-yaml").then((m) => m.yaml()),
  },
  plain: { id: "plain", label: "Plain Text", accentVar: "--lang-other", load: async () => null },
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
  rs: "rust",
  json: "json",
  jsonc: "json",
  css: "css",
  html: "html",
  htm: "html",
  md: "markdown",
  markdown: "markdown",
  yml: "yaml",
  yaml: "yaml",
};

// Lets ```ts blocks inside Markdown highlight with the same lazily loaded parsers.
const fencedLanguages: LanguageDescription[] = Object.values(LANGUAGES)
  .filter((language) => language.id !== "plain" && language.id !== "markdown")
  .map((language) =>
    LanguageDescription.of({
      name: language.label,
      alias: [language.id, ...Object.keys(BY_EXTENSION).filter((ext) => BY_EXTENSION[ext] === language.id)],
      load: async () => {
        const support = await language.load();
        if (!support) throw new Error(`No parser for ${language.id}`);
        return support;
      },
    }),
  );

export function languageForPath(path: string): Language {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return LANGUAGES[BY_EXTENSION[ext] ?? "plain"];
}

export async function syntaxFor(language: Language, sizeBytes: number): Promise<Extension> {
  if (sizeBytes > LARGE_FILE_BYTES) return [];
  return (await language.load()) ?? [];
}
