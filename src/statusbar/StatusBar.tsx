import { Show } from "solid-js";
import type { CursorInfo } from "../editor/Editor";
import type { Language } from "../editor/languages";
import "./StatusBar.css";

export interface StatusMessage {
  tone: "info" | "error";
  text: string;
}

interface StatusBarProps {
  language: Language;
  cursor: CursorInfo;
  message: StatusMessage | null;
}

export function StatusBar(props: StatusBarProps) {
  return (
    <footer class="statusbar" role="status">
      <div class="statusbar__group">
        <span class="statusbar__item">
          <span class="statusbar__dot" style={{ background: `var(${props.language.accentVar})` }} />
          {props.language.label}
        </span>
        <Show when={props.message}>
          {(message) => (
            <span class="statusbar__item" classList={{ "statusbar__item--error": message().tone === "error" }}>
              {message().text}
            </span>
          )}
        </Show>
      </div>
      <div class="statusbar__group">
        <Show when={props.cursor.selections > 1}>
          <span class="statusbar__item">{props.cursor.selections} cursors</span>
        </Show>
        <span class="statusbar__item">
          Ln {props.cursor.line}, Col {props.cursor.column}
        </span>
      </div>
    </footer>
  );
}
