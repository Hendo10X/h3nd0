import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import { EditorView, lineNumbers } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { unifiedMergeView } from "@codemirror/merge";
import { basename } from "../core/platform";
import { languageForPath, syntaxFor } from "../editor/languages";
import { h3nd0Theme } from "../editor/theme";
import { FileIcon } from "../ui/icons";
import { diffStats, type ProposedChange } from "./changes";
import "./agents.css";

interface ReviewPanelProps {
  root: string;
  changes: readonly ProposedChange[];
  onAccept: (path: string, text: string) => void;
  onReject: (path: string) => void;
  onClose: () => void;
}

// Every agent edit, as a diff, before anything touches the disk. Chunks can be reverted
// one by one in the diff; Accept writes whatever is left.
export function ReviewPanel(props: ReviewPanelProps) {
  let host!: HTMLDivElement;
  let panel!: HTMLElement;
  let view: EditorView | undefined;
  const [selected, setSelected] = createSignal<string | null>(props.changes[0]?.path ?? null);
  const current = createMemo(() => props.changes.find((c) => c.path === selected()) ?? props.changes[0] ?? null);
  const rel = (path: string) => (path.startsWith(props.root) ? path.slice(props.root.length + 1) : path);

  let ticket = 0;
  async function showDiff(change: ProposedChange | null) {
    view?.destroy();
    view = undefined;
    if (!change) return;
    const mine = ++ticket;
    const syntax = await syntaxFor(languageForPath(change.path), change.proposed.length);
    if (mine !== ticket) return;
    view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: change.proposed,
        extensions: [lineNumbers(), h3nd0Theme, syntax, unifiedMergeView({ original: change.original, mergeControls: true, gutter: true })],
      }),
    });
  }

  onMount(() => panel.focus());
  createEffect(on(() => current()?.path, () => void showDiff(current())));
  onCleanup(() => view?.destroy());

  // After accepting or rejecting, move on to the next file, or close when none are left.
  const settle = (path: string) => {
    const index = props.changes.findIndex((c) => c.path === path);
    const next = props.changes[index + 1] ?? props.changes[index - 1];
    if (!next || next.path === path) props.onClose();
    else setSelected(next.path);
  };

  return (
    <section
      ref={panel}
      class="review"
      tabIndex={-1}
      aria-label="Review agent changes"
      onKeyDown={(e) => {
        if (e.key === "Escape") props.onClose();
      }}
    >
      <aside class="review__list">
        <header class="review__list-header">
          <span class="review__title">Changes</span>
          <span class="review__count">{props.changes.length}</span>
          <button class="review__icon" title="Close (Escape)" aria-label="Close" onClick={() => props.onClose()}>
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
              <path d="M3 3l6 6M9 3l-6 6" />
            </svg>
          </button>
        </header>
        <For each={props.changes}>
          {(change) => {
            const stats = diffStats(change.original, change.proposed);
            return (
              <button
                class="review__file"
                classList={{ "review__file--selected": current()?.path === change.path }}
                title={change.path}
                onClick={() => setSelected(change.path)}
              >
                <FileIcon path={change.path} />
                <span class="review__file-name">{basename(change.path)}</span>
                <Show when={change.isNew}>
                  <span class="review__new">new</span>
                </Show>
                <span class="review__stats">
                  <span class="review__added">+{stats.added}</span>
                  <span class="review__removed">−{stats.removed}</span>
                </span>
              </button>
            );
          }}
        </For>
        <div class="review__bulk">
          <button class="review__button" onClick={() => props.changes.forEach((c) => props.onReject(c.path))}>
            Reject all
          </button>
          <button
            class="review__button review__button--primary"
            onClick={() => props.changes.forEach((c) => props.onAccept(c.path, c.proposed))}
          >
            Accept all
          </button>
        </div>
      </aside>
      <div class="review__main">
        <Show when={current()}>
          {(change) => (
            <header class="review__main-header">
              <span class="review__path">{rel(change().path)}</span>
              <span class="review__agent">by {change().agent}</span>
              <button
                class="review__button"
                onClick={() => {
                  const path = change().path;
                  props.onReject(path);
                  settle(path);
                }}
              >
                Reject
              </button>
              <button
                class="review__button review__button--primary"
                onClick={() => {
                  const path = change().path;
                  props.onAccept(path, view?.state.doc.toString() ?? change().proposed);
                  settle(path);
                }}
              >
                Accept
              </button>
            </header>
          )}
        </Show>
        <div ref={host} class="review__diff" />
      </div>
    </section>
  );
}
