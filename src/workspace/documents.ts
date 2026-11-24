import type { EditorState } from "@codemirror/state";
import type { TextFile } from "../core/fs";

export interface OpenDocument {
  file: TextFile;
  state: EditorState | null;
}

export class Documents {
  private readonly docs = new Map<string, OpenDocument>();

  add(file: TextFile): void {
    if (!this.docs.has(file.path)) this.docs.set(file.path, { file, state: null });
  }

  get(path: string): OpenDocument | undefined {
    return this.docs.get(path);
  }

  saveState(path: string, state: EditorState): void {
    const doc = this.docs.get(path);
    if (doc) doc.state = state;
  }

  remove(path: string): void {
    this.docs.delete(path);
  }
}
