import { createMemo, createSignal } from "solid-js";
import { Editor, type CursorInfo } from "./editor/Editor";
import { languageForPath } from "./editor/languages";
import { StatusBar } from "./statusbar/StatusBar";
import { WELCOME_DOC, WELCOME_PATH } from "./welcome";

export function App() {
  const [path] = createSignal(WELCOME_PATH);
  const [cursor, setCursor] = createSignal<CursorInfo>({ line: 1, column: 1, selections: 1 });
  const language = createMemo(() => languageForPath(path()));

  return (
    <div class="app">
      <Editor path={path()} doc={WELCOME_DOC} onCursorChange={setCursor} />
      <StatusBar language={language()} cursor={cursor()} />
    </div>
  );
}
