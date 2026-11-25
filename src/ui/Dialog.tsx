import { For, onMount } from "solid-js";
import "./dialog.css";

export interface DialogButton<T extends string> {
  id: T;
  label: string;
  tone?: "primary" | "danger";
}

export interface DialogRequest<T extends string = string> {
  title: string;
  body: string;
  buttons: readonly DialogButton<T>[];
  resolve: (choice: T | null) => void;
}

// Escape or clicking outside answers null ("cancel"); the last button is the default.
export function Dialog(props: { request: DialogRequest }) {
  let panel!: HTMLDivElement;
  const restore = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const answer = (choice: string | null) => {
    props.request.resolve(choice);
    if (restore?.isConnected) restore.focus();
  };
  onMount(() => panel.querySelector<HTMLButtonElement>("button:last-child")?.focus());

  return (
    <div class="dialog-backdrop" onMouseDown={() => answer(null)}>
      <div
        ref={panel}
        class="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dialog-title"
        aria-describedby="dialog-body"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            answer(null);
          }
        }}
      >
        <p id="dialog-title" class="dialog__title">{props.request.title}</p>
        <p id="dialog-body" class="dialog__body">{props.request.body}</p>
        <div class="dialog__actions">
          <For each={props.request.buttons}>
            {(button) => (
              <button class={`dialog__button ${button.tone ? `dialog__button--${button.tone}` : ""}`} onClick={() => answer(button.id)}>
                {button.label}
              </button>
            )}
          </For>
        </div>
      </div>
    </div>
  );
}
