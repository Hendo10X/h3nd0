import { Show } from "solid-js";
import type { CursorInfo } from "../editor/Editor";
import type { Language } from "../editor/languages";
import "./StatusBar.css";

export interface StatusMessage {
  tone: "info" | "error";
  text: string;
}

interface StatusBarProps {
  /** Null when the focused pane is empty. */
  language: Language | null;
  cursor: CursorInfo | null;
  message: StatusMessage | null;
}

export function StatusBar(props: StatusBarProps) {
  return (
    <footer class="statusbar" role="status">
      <div class="statusbar__group">
        <Show when={props.language}>
          {(language) => (
            <span class="statusbar__item">
              <span class="statusbar__dot" style={{ background: `var(${language().accentVar})` }} />
              {language().label}
            </span>
          )}
        </Show>
        <Show when={props.message}>
          {(message) => (
            <span class="statusbar__item" classList={{ "statusbar__item--error": message().tone === "error" }}>
              {message().text}
            </span>
          )}
        </Show>
      </div>
      <Show when={props.cursor}>
        {(cursor) => (
          <div class="statusbar__group">
            <Show when={cursor().selections > 1}>
              <span class="statusbar__item">{cursor().selections} cursors</span>
            </Show>
            <span class="statusbar__item">
              Ln {cursor().line}, Col {cursor().column}
            </span>
          </div>
        )}
      </Show>
    </footer>
  );
}
