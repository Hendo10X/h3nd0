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
import type { TextFile } from "../core/fs";
import { languageForPath, syntaxFor } from "./languages";
import { h3nd0Theme } from "./theme";

export interface CursorInfo {
  line: number;
  column: number;
  selections: number;
}

interface EditorProps {
  file: TextFile;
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

  function createState(text: string): EditorState {
    return EditorState.create({
      doc: text,
      extensions: [
        coreExtensions,
        language.of([]),
        EditorView.updateListener.of((update) => {
          if (update.selectionSet || update.docChanged) props.onCursorChange?.(cursorInfo(update.state));
        }),
      ],
    });
  }

  // Loading a parser is async, so two quick file switches could finish out of order and the
  // older one would win. Each request takes a ticket; only the newest is allowed to apply.
  let latestRequest = 0;
  async function applyLanguage(file: TextFile) {
    const ticket = ++latestRequest;
    const extension = await syntaxFor(languageForPath(file.path), file.sizeBytes);
    if (ticket !== latestRequest || !view) return;
    view.dispatch({ effects: language.reconfigure(extension) });
  }

  // A different file gets a brand-new state: its own document *and* its own undo history.
  // Dispatching a "replace everything" change instead would let Ctrl+Z undo back into the old file.
  function show(file: TextFile) {
    if (!view) return;
    view.setState(createState(file.text));
    props.onCursorChange?.(cursorInfo(view.state));
    void applyLanguage(file);
    view.focus();
  }

  onMount(() => {
    view = new EditorView({ parent: host });
    show(props.file);
  });

  // `defer` skips the first run: onMount already showed the initial file.
  createEffect(on(() => props.file, show, { defer: true }));

  onCleanup(() => view?.destroy());

  return <div ref={host} style={{ height: "100%", "min-height": "0", overflow: "hidden" }} />;
}
