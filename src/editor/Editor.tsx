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
  /** Key into `documents`. Changing it swaps the shown file without recreating the view. */
  path: string;
  documents: Documents;
  /** When true, the editor takes keyboard focus whenever it shows a file. */
  focused: boolean;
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

/**
 * One compartment shared by every state. States outlive editor views (they're kept in the
 * document registry), so a state made in one pane may later be shown in another. A per-view
 * compartment would then be a key that state has never heard of.
 */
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

  // Parsers load asynchronously. Each load takes a ticket per path; a stale result is dropped.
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
      // The user switched tabs while the parser loaded: apply it to the stored state instead.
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
      // A view-level hook, not an extension: it must not travel with the state into another pane.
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
