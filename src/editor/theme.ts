import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

/** Editor chrome: everything except syntax colours. Reads the Foglamp CSS variables. */
const chrome = EditorView.theme(
  {
    "&": {
      height: "100%",
      backgroundColor: "var(--background)",
      color: "var(--foreground)",
      fontSize: "var(--text-code)",
    },
    ".cm-scroller": {
      fontFamily: "var(--font-code)",
      fontVariantLigatures: "none",
      lineHeight: "1.6",
      scrollbarWidth: "thin",
      scrollbarColor: "#ffffff26 transparent",
    },
    ".cm-content": { caretColor: "var(--primary-accent)", padding: "12px 0" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--primary-accent)", borderLeftWidth: "2px" },
    "&.cm-focused": { outline: "none" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground":
      { backgroundColor: "#3080ff33" },
    ".cm-activeLine": { backgroundColor: "#ffffff05" },
    ".cm-gutters": {
      backgroundColor: "var(--background)",
      color: "#a1a1a166",
      border: "none",
    },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 12px 0 16px", minWidth: "48px" },
    ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--muted-foreground)" },
    ".cm-foldGutter .cm-gutterElement": { color: "#a1a1a166", padding: "0 4px" },
    ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": {
      backgroundColor: "#ffffff14",
      outline: "1px solid #ffffff26",
    },
    ".cm-nonmatchingBracket": { color: "var(--destructive)" },
    ".cm-foldPlaceholder": {
      backgroundColor: "var(--muted)",
      border: "none",
      color: "var(--muted-foreground)",
      borderRadius: "var(--radius-control)",
      padding: "0 6px",
    },
  },
  { dark: true },
);

/**
 * Syntax colours. Foglamp is near-monochrome, so most tokens stay in the grey range and colour
 * is saved for things the eye hunts for: strings, numbers, types. Provisional until a VS Code
 * theme importer exists (Beta).
 */
const syntax = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword], color: "#c8c8c8", fontWeight: "500" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "#6b6b6b", fontStyle: "italic" },
  { tag: [t.string, t.special(t.string), t.regexp], color: "#a7d7a0" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "#e9b37a" },
  { tag: [t.typeName, t.className, t.namespace], color: "#8cc4ff" },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], color: "#fafafa" },
  { tag: [t.definition(t.variableName), t.definition(t.propertyName)], color: "#ededed" },
  { tag: [t.propertyName, t.attributeName], color: "#d0d0d0" },
  { tag: [t.variableName, t.self], color: "#e4e4e4" },
  { tag: [t.operator, t.punctuation, t.separator, t.bracket], color: "#8a8a8a" },
  { tag: [t.tagName], color: "#8cc4ff" },
  { tag: t.invalid, color: "var(--destructive)" },
]);

export const h3nd0Theme = [chrome, syntaxHighlighting(syntax)];
