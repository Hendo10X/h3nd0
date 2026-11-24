import { createMemo, createSignal, onCleanup } from "solid-js";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { Editor, type CursorInfo } from "./editor/Editor";
import { languageForPath } from "./editor/languages";
import { StatusBar, type StatusMessage } from "./statusbar/StatusBar";
import { isFsError, readTextFile, type TextFile } from "./core/fs";
import { basename, hasModKey, isTauri } from "./core/platform";
import { WELCOME_FILE } from "./welcome";

export function App() {
  const [file, setFile] = createSignal<TextFile>(WELCOME_FILE);
  const [cursor, setCursor] = createSignal<CursorInfo>({ line: 1, column: 1, selections: 1 });
  const [message, setMessage] = createSignal<StatusMessage | null>(null);
  const language = createMemo(() => languageForPath(file().path));

  async function openFile() {
    if (!isTauri()) {
      setMessage({ tone: "error", text: "Opening files needs the desktop app: pnpm tauri dev" });
      return;
    }
    const path = await open({ multiple: false, directory: false });
    if (path === null) return; // user cancelled the dialog

    try {
      const opened = await readTextFile(path);
      setFile(opened);
      setMessage(null);
      await getCurrentWindow().setTitle(`${basename(opened.path)} — h3nd0`);
    } catch (err) {
      setMessage({ tone: "error", text: isFsError(err) ? `${basename(path)}: ${err.message}` : String(err) });
    }
  }

  // Temporary global shortcut until the command registry + keybinding layer lands (with Cmd+Shift+P).
  const onKeyDown = (event: KeyboardEvent) => {
    if (hasModKey(event) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "o") {
      event.preventDefault();
      void openFile();
    }
  };
  window.addEventListener("keydown", onKeyDown);
  onCleanup(() => window.removeEventListener("keydown", onKeyDown));

  return (
    <div class="app">
      <Editor file={file()} onCursorChange={setCursor} />
      <StatusBar language={language()} cursor={cursor()} message={message()} />
    </div>
  );
}
