import type { EditorState } from "@codemirror/state";
import { isFsError, readTextFile, writeTextFile } from "../core/fs";
import { basename, isTauri } from "../core/platform";
import { viewFor } from "../editor/Editor";
import type { DialogRequest } from "../ui/Dialog";
import { toText, type Documents } from "./documents";

type Status = (message: { tone: "info" | "error"; text: string }) => void;
type Ask = <T extends string>(request: Omit<DialogRequest<T>, "resolve">) => Promise<T | null>;

export function createFileActions(documents: Documents, status: Status, ask: Ask) {
  // The live view's state is newer than the stored copy whenever the file is on screen.
  const currentState = (path: string): EditorState | null => viewFor(path)?.state ?? documents.get(path)?.state ?? null;

  async function save(path: string): Promise<boolean> {
    const state = currentState(path);
    if (!state) return true;
    if (!isTauri()) {
      status({ tone: "error", text: "Saving needs the desktop app: pnpm tauri dev" });
      return false;
    }
    try {
      await writeTextFile(path, documents.textToSave(path, state));
      documents.markSaved(path, state.doc);
      return true;
    } catch (err) {
      status({ tone: "error", text: `${basename(path)}: ${isFsError(err) ? err.message : String(err)}` });
      return false;
    }
  }

  async function saveAll(): Promise<boolean> {
    for (const path of documents.dirtyPaths()) if (!(await save(path))) return false;
    return true;
  }

  // Resolves true when it's fine to close: nothing unsaved, saved, or the user chose to discard.
  async function confirmDiscard(paths: readonly string[]): Promise<boolean> {
    const dirty = paths.filter((path) => documents.isDirty(path));
    if (dirty.length === 0) return true;
    const choice = await ask({
      title: dirty.length === 1 ? `Save changes to ${basename(dirty[0]!)}?` : `Save changes to ${dirty.length} files?`,
      body: "Your changes will be lost if you don't save them.",
      buttons: [
        { id: "discard", label: "Don't save", tone: "danger" },
        { id: "cancel", label: "Cancel" },
        { id: "save", label: "Save", tone: "primary" },
      ],
    });
    if (choice !== "save") return choice === "discard";
    for (const path of dirty) if (!(await save(path))) return false;
    return true;
  }

  // Files changed outside h3nd0: clean ones reload; unsaved ones keep your edits and warn.
  async function reloadChanged(paths: readonly string[]): Promise<void> {
    for (const path of paths) {
      const doc = documents.get(path);
      if (!doc) continue;
      let text: string;
      try {
        text = (await readTextFile(path)).text;
      } catch (err) {
        if (isFsError(err) && err.kind === "notFound") status({ tone: "info", text: `${basename(path)} was deleted on disk` });
        continue;
      }
      if (documents.isDirty(path)) {
        if (!toText(text).eq(doc.baseline)) {
          status({ tone: "error", text: `${basename(path)} changed on disk; your unsaved edits were kept` });
        }
        continue;
      }
      if (!documents.setBaseline(path, text)) continue;

      const replace = (state: EditorState) => ({ changes: { from: 0, to: state.doc.length, insert: toText(text) } });
      const view = viewFor(path);
      if (view) view.dispatch(replace(view.state));
      else if (doc.state) documents.saveState(path, doc.state.update(replace(doc.state)).state);
      else documents.replaceFile(path, { ...doc.file, text, sizeBytes: text.length });
      status({ tone: "info", text: `Reloaded ${basename(path)}` });
    }
  }

  return { save, saveAll, confirmDiscard, reloadChanged };
}
