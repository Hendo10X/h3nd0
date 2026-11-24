import { createEffect, on, onCleanup, onMount } from "solid-js";
import { Compartment, EditorState } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, foldGutter, foldKeymap, indentOnInput } from "@codemirror/language";
import { languageForPath, syntaxFor } from "./languages";
import { h3nd0Theme } from "./theme";

export interface CursorInfo {
  line: number;
  column: number;
  selections: number;
}

interface EditorProps {
  path: string;
  doc: string;
  onCursorChange?: (cursor: CursorInfo) => void;
}

/** The fixed set of editing behaviours every buffer gets. Chosen one by one; no `basicSetup`. */
const coreExtensions = [
  lineNumbers(),
  highlightActiveLineGutter(),
  foldGutter(),
  highlightSpecialChars(),
  history(),
  drawSelection(),
  dropCursor(),
  // Multi-cursor, VS Code style: Alt+click adds a cursor, Shift+Alt+drag selects a column.
  // (CodeMirror's defaults are Ctrl+click and Alt+drag, which would surprise VS Code users.)
  EditorState.allowMultipleSelections.of(true),
  EditorView.clickAddsSelectionRange.of((event) => event.altKey && !event.shiftKey),
  rectangularSelection({ eventFilter: (event) => event.altKey && event.shiftKey }),
  indentOnInput(),
  bracketMatching(),
  highlightActiveLine(),
  keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
  h3nd0Theme,
];

function cursorInfo(state: EditorState): CursorInfo {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  return { line: line.number, column: head - line.from + 1, selections: state.selection.ranges.length };
}

export function Editor(props: EditorProps) {
  let host!: HTMLDivElement;
  let view: EditorView | undefined;

  // A compartment is a slot in the config we can swap later without rebuilding the editor.
  const language = new Compartment();

  // Loading a parser is async, so two quick path changes could finish out of order and the
  // older one would win. Each request takes a ticket; only the newest is allowed to apply.
  let latestRequest = 0;
  async function applyLanguage() {
    const ticket = ++latestRequest;
    const extension = await syntaxFor(languageForPath(props.path), new Blob([props.doc]).size);
    if (ticket !== latestRequest || !view) return;
    view.dispatch({ effects: language.reconfigure(extension) });
  }

  onMount(() => {
    view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: props.doc,
        extensions: [
          coreExtensions,
          language.of([]),
          EditorView.updateListener.of((update) => {
            if (update.selectionSet || update.docChanged) props.onCursorChange?.(cursorInfo(update.state));
          }),
        ],
      }),
    });
    props.onCursorChange?.(cursorInfo(view.state));
    view.focus();
    void applyLanguage();
  });

  // When the path changes, swap only the language slot. `defer` skips the first run:
  // onMount already loads the initial language, so we never depend on effect ordering.
  createEffect(on(() => props.path, () => void applyLanguage(), { defer: true }));

  onCleanup(() => view?.destroy());

  return <div ref={host} style={{ height: "100%", "min-height": "0", overflow: "hidden" }} />;
}
