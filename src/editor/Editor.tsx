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
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, indentUnit } from "@codemirror/language";
import { detectIndent } from "./indent";
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search";
import { createFindPanel, openFind } from "./findPanel";
import type { Documents } from "../workspace/documents";
import type { TextFile } from "../core/fs";
import { lspExtension } from "../lsp/extension";
import { LARGE_FILE_BYTES, languageForPath, syntaxFor } from "./languages";
import { h3nd0Theme } from "./theme";

// line is 1-based; columns are UTF-16 offsets within the line.
export interface RevealTarget {
  path: string;
  line: number;
  column: number;
  endColumn: number;
}

export interface CursorInfo {
  line: number;
  column: number;
  selections: number;
}

interface EditorProps {
  path: string;
  documents: Documents;
  focused: boolean;
  reveal: RevealTarget | null;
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
  search({ top: true, createPanel: createFindPanel }),
  highlightSelectionMatches(),
  keymap.of([
    { key: "Mod-f", run: (view) => (openFind(view, false), true), preventDefault: true },
    { key: "Mod-h", run: (view) => (openFind(view, true), true), preventDefault: true },
    ...searchKeymap,
    ...defaultKeymap,
    ...historyKeymap,
    ...foldKeymap,
    indentWithTab,
  ]),
  h3nd0Theme,
];

let lastFocused: EditorView | null = null;

// Word wrap is a setting for every editor, so it lives in one shared compartment.
const wrapSlot = new Compartment();
let wrapEnabled = false;
const wrapExtension = () => (wrapEnabled ? EditorView.lineWrapping : []);

export function setWordWrap(on: boolean): void {
  wrapEnabled = on;
  for (const view of liveViews.values()) view.dispatch({ effects: wrapSlot.reconfigure(wrapExtension()) });
}
const liveViews = new Map<string, EditorView>();

// The view currently showing a file, if any: its state is newer than the stored copy.
export function viewFor(path: string): EditorView | undefined {
  return liveViews.get(path);
}

// The editor menu commands act on: the most recently focused one that still exists.
export function activeEditor(): EditorView | null {
  return lastFocused;
}

// Shared by every state: states outlive views and may be shown in another pane.
const languageSlot = new Compartment();

function createState(file: TextFile): EditorState {
  const lsp = file.sizeBytes > LARGE_FILE_BYTES ? [] : lspExtension(file.path);
  // Tab inserts the file's own indentation (tabs or its space width), not a fixed default.
  const indent = detectIndent(file.text);
  const unit = indent.kind === "tabs" ? "\t" : " ".repeat(indent.size);
  return EditorState.create({ doc: file.text, extensions: [coreExtensions, languageSlot.of([]), wrapSlot.of(wrapExtension()), indentUnit.of(unit), lsp] });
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
    view.setState(doc.state ?? createState(doc.file));
    if (shownPath !== undefined && liveViews.get(shownPath) === view) liveViews.delete(shownPath);
    liveViews.set(path, view);
    shownPath = path;
    // A stored state may predate the latest word-wrap setting.
    view.dispatch({ effects: wrapSlot.reconfigure(wrapExtension()) });
    if (isNew) {
      props.documents.saveState(path, view.state);
      void loadLanguage(path);
    }
    report();
    if (props.focused) view.focus();
  }

  function reveal(target: RevealTarget | null) {
    if (!view || !target || target.path !== shownPath) return;
    const doc = view.state.doc;
    const line = doc.line(Math.min(Math.max(target.line, 1), doc.lines));
    const from = Math.min(line.from + target.column, line.to);
    const to = Math.min(line.from + target.endColumn, line.to);
    view.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: "center" }) });
    view.focus();
  }

  onMount(() => {
    view = new EditorView({
      parent: host,
      // View-level hook, not an extension, so it doesn't travel with the state.
      dispatchTransactions(transactions, v) {
        v.update(transactions);
        if (shownPath !== undefined && transactions.some((tr) => tr.docChanged)) props.documents.track(shownPath, v.state);
        if (transactions.some((tr) => tr.selection || tr.docChanged)) report();
      },
    });
    view.contentDOM.addEventListener("focus", () => {
      lastFocused = view ?? null;
    });
    show(props.path);
  });

  createEffect(on(() => props.path, show, { defer: true }));
  createEffect(on(() => props.reveal, reveal, { defer: true }));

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
    if (lastFocused === view) lastFocused = null;
    if (shownPath !== undefined && liveViews.get(shownPath) === view) liveViews.delete(shownPath);
    view?.destroy();
  });

  return <div ref={host} class="editor-host" />;
}
