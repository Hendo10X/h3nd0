import { Text, type EditorState } from "@codemirror/state";
import type { TextFile } from "../core/fs";

export type LineEnding = "\n" | "\r\n";

export interface OpenDocument {
  file: TextFile;
  state: EditorState | null;
  // The text as last loaded or saved; the document is unsaved when it differs.
  baseline: Text;
  // CodeMirror stores lines without endings, so the file's own ending is remembered for saving.
  eol: LineEnding;
}

export function toText(text: string): Text {
  return Text.of(text.split(/\r\n|\r|\n/));
}

export function detectLineEnding(text: string): LineEnding {
  return text.includes("\r\n") ? "\r\n" : "\n";
}

export class Documents {
  private readonly docs = new Map<string, OpenDocument>();
  private readonly dirty = new Set<string>();
  onDirtyChange: (path: string, dirty: boolean) => void = () => {};
  // Every edit, not just the first: auto save waits for typing to stop.
  onEdited: (path: string) => void = () => {};

  add(file: TextFile): void {
    if (this.docs.has(file.path)) return;
    this.docs.set(file.path, { file, state: null, baseline: toText(file.text), eol: detectLineEnding(file.text) });
  }

  get(path: string): OpenDocument | undefined {
    return this.docs.get(path);
  }

  saveState(path: string, state: EditorState): void {
    const doc = this.docs.get(path);
    if (doc) doc.state = state;
  }

  isDirty(path: string): boolean {
    return this.dirty.has(path);
  }

  dirtyPaths(): string[] {
    return [...this.dirty];
  }

  // Called after edits; cheap because Text.eq compares the tree's chunks, not a full string.
  track(path: string, state: EditorState): void {
    const doc = this.docs.get(path);
    if (!doc) return;
    this.setDirty(path, !state.doc.eq(doc.baseline));
    this.onEdited(path);
  }

  textToSave(path: string, state: EditorState): string {
    const eol = this.docs.get(path)?.eol ?? "\n";
    return state.doc.sliceString(0, state.doc.length, eol);
  }

  markSaved(path: string, saved: Text): void {
    const doc = this.docs.get(path);
    if (!doc) return;
    doc.baseline = saved;
    this.setDirty(path, false);
  }

  // A newer copy arrived from disk: it becomes the baseline. Returns false when nothing changed.
  setBaseline(path: string, text: string): boolean {
    const doc = this.docs.get(path);
    if (!doc) return false;
    const next = toText(text);
    if (next.eq(doc.baseline)) return false;
    doc.baseline = next;
    doc.eol = detectLineEnding(text);
    return true;
  }

  replaceFile(path: string, file: TextFile): void {
    const doc = this.docs.get(path);
    if (doc) doc.file = file;
  }

  remove(path: string): void {
    this.docs.delete(path);
    this.setDirty(path, false);
  }

  private setDirty(path: string, dirty: boolean) {
    if (dirty === this.dirty.has(path)) return;
    if (dirty) this.dirty.add(path);
    else this.dirty.delete(path);
    this.onDirtyChange(path, dirty);
  }
}
