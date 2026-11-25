import { Show } from "solid-js";
import type { CursorInfo } from "../editor/Editor";
import type { Language } from "../editor/languages";
import { MorphLoader } from "../ui/MorphLoader";
import "./StatusBar.css";

export interface StatusMessage {
  tone: "info" | "error";
  text: string;
}

export interface FileStatus {
  errors: number;
  warnings: number;
  server: { label: string; tone: "ok" | "busy" | "warn" | "off"; title: string } | null;
  eol: "LF" | "CRLF";
  indent: string;
}

interface StatusBarProps {
  language: Language | null;
  cursor: CursorInfo | null;
  message: StatusMessage | null;
  file: FileStatus | null;
  agent: { label: string; tone: "working" | "waiting" | "review" | "done" | "failed" } | null;
  onAgent: () => void;
  insightsOpen: boolean;
  insightsHint: string | null;
  onToggleInsights: () => void;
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
      <div class="statusbar__group">
        <Show when={props.file}>
          {(file) => (
            <span
              class="statusbar__item statusbar__problems"
              classList={{ "statusbar__problems--errors": file().errors > 0, "statusbar__problems--warnings": file().errors === 0 && file().warnings > 0 }}
              title={`${file().errors} error${file().errors === 1 ? "" : "s"}, ${file().warnings} warning${file().warnings === 1 ? "" : "s"} in this file`}
            >
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
                <circle cx="8" cy="8" r="6" />
                <path d="M5.5 5.5l5 5M10.5 5.5l-5 5" />
              </svg>
              {file().errors}
              <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
                <path d="M8 2l6.5 11.5h-13zM8 6.5v3.5M8 11.8v.2" stroke-linejoin="round" />
              </svg>
              {file().warnings}
            </span>
          )}
        </Show>
        <Show when={props.cursor}>
          {(cursor) => (
            <>
              <Show when={cursor().selections > 1}>
                <span class="statusbar__item">{cursor().selections} cursors</span>
              </Show>
              <span class="statusbar__item">
                Ln {cursor().line}, Col {cursor().column}
              </span>
            </>
          )}
        </Show>
        <Show when={props.file}>
          {(file) => (
            <>
              <span class="statusbar__item" title="Indentation detected from the file">{file().indent}</span>
              <span class="statusbar__item" title={file().eol === "CRLF" ? "Windows line endings (\\r\\n), kept when saving" : "Unix line endings (\\n), kept when saving"}>
                {file().eol}
              </span>
              <span class="statusbar__item">UTF-8</span>
              <Show when={file().server}>
                {(server) => (
                  <span class="statusbar__item statusbar__server" title={server().title}>
                    <span class={`statusbar__server-dot statusbar__server-dot--${server().tone}`} />
                    {server().label}
                  </span>
                )}
              </Show>
            </>
          )}
        </Show>
        <Show when={props.agent}>
          {(agent) => (
            <button class={`statusbar__agent statusbar__agent--${agent().tone}`} onMouseDown={(e) => e.preventDefault()} onClick={() => props.onAgent()}>
              <Show when={agent().tone === "working"} fallback={<span class="statusbar__agent-dot" aria-hidden="true" />}>
                <MorphLoader size={10} />
              </Show>
              {agent().label}
            </button>
          )}
        </Show>
        <button
          class="statusbar__button"
          classList={{ "statusbar__button--active": props.insightsOpen }}
          title={`Project Insights${props.insightsHint ? ` (${props.insightsHint})` : ""}`}
          aria-label="Project Insights"
          aria-pressed={props.insightsOpen}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => props.onToggleInsights()}
        >
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true">
            <path d="M2.5 13.5h11M4.5 11V7M8 11V3.5M11.5 11V8.5" />
          </svg>
        </button>
      </div>
    </footer>
  );
}
