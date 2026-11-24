import type { EditorState } from "@codemirror/state";
import type { TextFile } from "../core/fs";

export interface OpenDocument {
  file: TextFile;
  /** Latest editor state (text, selections, undo history). Null until first shown. */
  state: EditorState | null;
}

/**
 * Every open file, keyed by path. Deliberately *not* reactive: editor state changes on every
 * keystroke, and nothing in the UI needs to re-render when it does. The editor view writes
 * here when it switches away from a file, and reads from here when it switches back.
 *
 * Because state lives here and not in the view, views are disposable. Splitting or
 * collapsing panes can destroy and recreate editors without losing undo history or cursors.
 */
export class Documents {
  private readonly docs = new Map<string, OpenDocument>();

  /** Adds a file. If it's already open, the open copy (with its edits) wins. */
  add(file: TextFile): void {
    if (!this.docs.has(file.path)) this.docs.set(file.path, { file, state: null });
  }

  get(path: string): OpenDocument | undefined {
    return this.docs.get(path);
  }

  /** Ignored for paths that were closed meanwhile, so a late save can't resurrect a closed file. */
  saveState(path: string, state: EditorState): void {
    const doc = this.docs.get(path);
    if (doc) doc.state = state;
  }

  remove(path: string): void {
    this.docs.delete(path);
  }
}
