import { RangeSet, StateField, type Extension, type Text } from "@codemirror/state";
import { EditorView, GutterMarker, ViewPlugin, gutterLineClass, hoverTooltip, keymap } from "@codemirror/view";
import { autocompletion, insertCompletionText, type Completion, type CompletionSource } from "@codemirror/autocomplete";
import { forEachDiagnostic, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import type { RevealTarget } from "../editor/Editor";
import { familyFor, type LanguageServers, type LspCompletionItem, type LspDiagnostic, type Position } from "./servers";

let servers: LanguageServers | null = null;
let goto: ((target: RevealTarget) => void) | null = null;

// Set by App when a folder opens or closes; editor states read it at call time.
export function setLanguageServers(next: LanguageServers | null): void {
  servers = next;
}

export function setGotoDefinition(handler: (target: RevealTarget) => void): void {
  goto = handler;
}

// Both LSP (by default) and CodeMirror count UTF-16 units, so only lines need converting.
export function toPosition(doc: Text, offset: number): Position {
  const line = doc.lineAt(offset);
  return { line: line.number - 1, character: offset - line.from };
}

export function toOffset(doc: Text, position: Position): number {
  if (position.line >= doc.lines) return doc.length;
  const line = doc.line(Math.max(0, position.line) + 1);
  return Math.min(line.from + Math.max(0, position.character), line.to);
}

const SEVERITY = { 1: "error", 2: "warning", 3: "info", 4: "hint" } as const;

export function toDiagnostics(doc: Text, diagnostics: readonly LspDiagnostic[]): Diagnostic[] {
  return diagnostics.map((d) => {
    const from = toOffset(doc, d.range.start);
    return {
      from,
      to: Math.max(from, toOffset(doc, d.range.end)),
      severity: SEVERITY[d.severity ?? 1],
      message: d.message,
      ...(d.source ? { source: d.source } : {}),
    };
  });
}

const KIND: Record<number, string> = {
  2: "method", 3: "function", 4: "class", 5: "property", 6: "variable", 7: "class", 8: "interface",
  9: "namespace", 10: "property", 12: "constant", 13: "enum", 14: "keyword", 21: "constant",
  22: "class", 25: "type",
};

function docText(documentation: LspCompletionItem["documentation"]): string | undefined {
  if (!documentation) return undefined;
  return typeof documentation === "string" ? documentation : documentation.value;
}

function completionSource(path: string): CompletionSource {
  return async (context) => {
    const word = context.matchBefore(/[\w$]+/);
    const afterDot = context.matchBefore(/\.$/) !== null;
    if (!context.explicit && !word && !afterDot) return null;
    const lsp = servers;
    if (!lsp) return null;

    const doc = context.state.doc;
    const items = await lsp.completion(path, toPosition(doc, context.pos));
    if (context.aborted || items.length === 0) return null;
    const from = word ? word.from : context.pos;

    const options: Completion[] = items.map((item) => {
      const edit = item.textEdit;
      const text = edit?.newText ?? item.insertText ?? item.label;
      const range = edit?.range ?? edit?.insert;
      const info = docText(item.documentation);
      return {
        label: item.label,
        ...(KIND[item.kind ?? 0] ? { type: KIND[item.kind ?? 0] } : {}),
        ...(item.detail ? { detail: item.detail } : {}),
        ...(info ? { info } : {}),
        apply: (view, _completion, _from, to) => {
          const start = range ? toOffset(view.state.doc, range.start) : from;
          view.dispatch(insertCompletionText(view.state, text, start, to));
        },
      };
    });
    // validFor lets CodeMirror keep filtering locally while you type more of the same word.
    return { from, options, validFor: /^[\w$]*$/ };
  };
}

function renderHover(markdown: string): HTMLElement {
  const root = document.createElement("div");
  root.className = "cm-lsp-hover";
  const parts = markdown.split(/```[\w-]*\n?/);
  parts.forEach((part, i) => {
    const text = part.trim();
    if (!text) return;
    const el = document.createElement(i % 2 === 1 ? "pre" : "p");
    el.textContent = text;
    root.appendChild(el);
  });
  return root;
}

function hover(path: string) {
  return hoverTooltip(async (view, pos) => {
    const lsp = servers;
    if (!lsp) return null;
    const text = await lsp.hover(path, toPosition(view.state.doc, pos));
    if (!text) return null;
    return { pos, create: () => ({ dom: renderHover(text) }) };
  });
}

async function goToDefinition(view: EditorView, path: string, pos: number): Promise<void> {
  const lsp = servers;
  if (!lsp || !goto) return;
  const target = await lsp.definition(path, toPosition(view.state.doc, pos));
  if (!target) return;
  goto({
    path: target.path,
    line: target.range.start.line + 1,
    column: target.range.start.character,
    endColumn: target.range.start.line === target.range.end.line ? target.range.end.character : target.range.start.character,
  });
}

class LineSeverity extends GutterMarker {
  override readonly elementClass: string;
  constructor(severity: "error" | "warning") {
    super();
    this.elementClass = `cm-line-${severity}`;
  }
}
const ERROR_LINE = new LineSeverity("error");
const WARNING_LINE = new LineSeverity("warning");

// Marks the line number itself (a pill) instead of adding a separate gutter column of dots.
const severityLines = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(value, tr) {
    if (!tr.docChanged && tr.effects.length === 0) return value;
    const worst = new Map<number, "error" | "warning">();
    forEachDiagnostic(tr.state, (d, from) => {
      if (d.severity !== "error" && d.severity !== "warning") return;
      const line = tr.state.doc.lineAt(from).from;
      if (worst.get(line) !== "error") worst.set(line, d.severity);
    });
    const ranges = [...worst.entries()]
      .sort(([a], [b]) => a - b)
      .map(([line, severity]) => (severity === "error" ? ERROR_LINE : WARNING_LINE).range(line));
    return RangeSet.of(ranges);
  },
  provide: (field) => gutterLineClass.from(field),
});

const KIND_BADGE: Record<string, { letter: string; color: string }> = {
  function: { letter: "f", color: "var(--syntax-function)" },
  method: { letter: "m", color: "var(--syntax-function)" },
  variable: { letter: "v", color: "var(--syntax-keyword)" },
  constant: { letter: "c", color: "var(--syntax-number)" },
  property: { letter: "p", color: "var(--syntax-property)" },
  class: { letter: "C", color: "var(--syntax-type)" },
  interface: { letter: "I", color: "var(--syntax-type)" },
  type: { letter: "T", color: "var(--syntax-type)" },
  enum: { letter: "E", color: "var(--syntax-string)" },
  namespace: { letter: "N", color: "var(--syntax-tag)" },
  keyword: { letter: "k", color: "var(--syntax-special)" },
};

function kindBadge(completion: Completion): Node {
  const badge = document.createElement("span");
  const kind = KIND_BADGE[completion.type ?? ""] ?? { letter: "·", color: "var(--muted-foreground)" };
  badge.className = "cm-completion-badge";
  badge.textContent = kind.letter;
  badge.style.color = kind.color;
  return badge;
}

function sync(path: string) {
  return ViewPlugin.define((view) => {
    let alive = true;
    const apply = (diagnostics: readonly LspDiagnostic[]) =>
      queueMicrotask(() => {
        if (alive) view.dispatch(setDiagnostics(view.state, toDiagnostics(view.state.doc, diagnostics)));
      });

    const lsp = servers;
    void lsp?.open(path, view.state.doc.toString());
    const unsubscribe = lsp?.onDiagnostics(path, apply);
    if (lsp) apply(lsp.diagnosticsFor(path));

    return {
      update(update) {
        if (update.docChanged) servers?.update(path, () => update.view.state.doc.toString());
      },
      destroy() {
        alive = false;
        unsubscribe?.();
      },
    };
  });
}

export function lspExtension(path: string): Extension {
  if (!familyFor(path)) return [];
  return [
    sync(path),
    severityLines,
    autocompletion({
      override: [completionSource(path)],
      icons: false,
      addToOptions: [{ render: kindBadge, position: 20 }],
      maxRenderedOptions: 60,
    }),
    hover(path),
    keymap.of([
      {
        key: "F12",
        run: (view) => {
          void goToDefinition(view, path, view.state.selection.main.head);
          return true;
        },
      },
    ]),
    EditorView.domEventHandlers({
      mousedown: (event, view) => {
        if (!(event.ctrlKey || event.metaKey) || event.button !== 0) return false;
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
        if (pos === null) return false;
        event.preventDefault();
        void goToDefinition(view, path, pos);
        return true;
      },
    }),
  ];
}
