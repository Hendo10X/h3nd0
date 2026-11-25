import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";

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

// Colours live in tokens.css (--syntax-*), so a theme switch only swaps variables.
// TODO: replace with VS Code theme import (Beta).
const syntax = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier], color: "var(--syntax-keyword)" },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "var(--syntax-comment)", fontStyle: "italic" },
  { tag: [t.string, t.special(t.string), t.attributeValue, t.character], color: "var(--syntax-string)" },
  { tag: [t.regexp, t.escape, t.meta, t.annotation, t.macroName, t.processingInstruction], color: "var(--syntax-special)" },
  { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom, t.unit, t.constant(t.variableName), t.color], color: "var(--syntax-number)" },
  { tag: [t.typeName, t.className, t.namespace, t.standard(t.typeName), t.special(t.variableName)], color: "var(--syntax-type)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: "var(--syntax-function)" },
  { tag: [t.propertyName, t.attributeName, t.labelName], color: "var(--syntax-property)" },
  { tag: [t.self, t.tagName, t.angleBracket], color: "var(--syntax-tag)" },
  { tag: [t.variableName, t.definition(t.variableName), t.definition(t.propertyName), t.local(t.variableName)], color: "var(--syntax-text)" },
  { tag: [t.operator, t.derefOperator, t.arithmeticOperator, t.logicOperator, t.compareOperator, t.updateOperator, t.typeOperator], color: "var(--syntax-operator)" },
  { tag: [t.punctuation, t.separator, t.bracket, t.paren, t.squareBracket, t.brace], color: "var(--syntax-punctuation)" },
  { tag: t.heading, color: "var(--syntax-function)", fontWeight: "600" },
  { tag: t.strong, fontWeight: "600" },
  { tag: t.emphasis, fontStyle: "italic" },
  { tag: t.strikethrough, textDecoration: "line-through" },
  { tag: [t.link, t.url], color: "var(--syntax-type)", textDecoration: "underline" },
  { tag: t.quote, color: "var(--syntax-comment)", fontStyle: "italic" },
  { tag: t.monospace, color: "var(--syntax-string)" },
  { tag: t.invalid, color: "var(--destructive)" },
]);

export const h3nd0Theme = [chrome, syntaxHighlighting(syntax)];
