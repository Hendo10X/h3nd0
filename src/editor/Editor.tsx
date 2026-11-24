import { createEffect, on, onCleanup, onMount } from "solid-js";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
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
import type { Documents } from "../workspace/documents";
import { languageForPath, syntaxFor } from "./languages";
import { h3nd0Theme } from "./theme";

export interface CursorInfo {
  line: number;
  column: number;
  selections: number;
}

interface EditorProps {
  path: string;
  documents: Documents;
  focused: boolean;
  onCursorChange?: (cursor: CursorInfo) => void;
}

const coreExtensions = [
  lineNumbers(),
  highlightActiveLineGutter(),
  foldGutter(),
  highlightSpecialChars(),
  history(),
  drawSelection(),
  dropCursor(),
  EditorState.allowMultipleSelections.of(true),
  EditorView.clickAddsSelectionRange.of((event) => event.altKey && !event.shiftKey),
  rectangularSelection({ eventFilter: (event) => event.altKey && event.shiftKey }),
  indentOnInput(),
  bracketMatching(),
  highlightActiveLine(),
  keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap, indentWithTab]),
  h3nd0Theme,
];

// Shared by every state: states outlive views and may be shown in another pane.
const languageSlot = new Compartment();

function createState(text: string): EditorState {
  return EditorState.create({ doc: text, extensions: [coreExtensions, languageSlot.of([])] });
}

function cursorInfo(state: EditorState): CursorInfo {
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  return { line: line.number, column: head - line.from + 1, selections: state.selection.ranges.length };
}

export function Editor(props: EditorProps) {
  let host!: HTMLDivElement;
  let view: EditorView | undefined;
  let shownPath: string | undefined;

  const report = () => view && props.onCursorChange?.(cursorInfo(view.state));

  const latestLoad = new Map<string, number>();

  async function loadLanguage(path: string) {
    const doc = props.documents.get(path);
    if (!doc) return;
    const ticket = (latestLoad.get(path) ?? 0) + 1;
    latestLoad.set(path, ticket);

    const extension: Extension = await syntaxFor(languageForPath(path), doc.file.sizeBytes);
    if (latestLoad.get(path) !== ticket) return;
    const effects = languageSlot.reconfigure(extension);

    if (view && shownPath === path) {
      view.dispatch({ effects });
    } else {
      const stored = props.documents.get(path)?.state;
      if (stored) props.documents.saveState(path, stored.update({ effects }).state);
    }
  }

  function show(path: string) {
    if (!view) return;
    if (shownPath !== undefined) props.documents.saveState(shownPath, view.state);

    const doc = props.documents.get(path);
    if (!doc) return;
    const isNew = doc.state === null;
    view.setState(doc.state ?? createState(doc.file.text));
    shownPath = path;
    if (isNew) {
      props.documents.saveState(path, view.state);
      void loadLanguage(path);
    }
    report();
    if (props.focused) view.focus();
  }

  onMount(() => {
    view = new EditorView({
      parent: host,
      // View-level hook, not an extension, so it doesn't travel with the state.
      dispatchTransactions(transactions, v) {
        v.update(transactions);
        if (transactions.some((tr) => tr.selection || tr.docChanged)) report();
      },
    });
    show(props.path);
  });

  createEffect(on(() => props.path, show, { defer: true }));

  createEffect(
    on(
      () => props.focused,
      (focused) => {
        if (focused && view) {
          view.focus();
          report();
        }
      },
      { defer: true },
    ),
  );

  onCleanup(() => {
    if (view && shownPath !== undefined) props.documents.saveState(shownPath, view.state);
    view?.destroy();
  });

  return <div ref={host} class="editor-host" />;
}
