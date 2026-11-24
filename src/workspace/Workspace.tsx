import { For, Match, Show, Switch, createEffect } from "solid-js";
import { Editor } from "../editor/Editor";
import { languageForPath } from "../editor/languages";
import { basename, isMac } from "../core/platform";
import { useWorkspace } from "./context";
import type { LayoutNode, Pane, Split } from "./layout";
import "./workspace.css";

export function Workspace() {
  const ws = useWorkspace();
  return (
    <main class="workspace">
      <LayoutView node={ws.layout().root} />
    </main>
  );
}

/** Recursive: a split renders two more LayoutViews. */
function LayoutView(props: { node: LayoutNode }) {
  return (
    <Switch>
      <Match when={props.node.kind === "pane" && props.node}>{(pane) => <PaneView pane={pane()} />}</Match>
      <Match when={props.node.kind === "split" && props.node}>{(split) => <SplitView split={split()} />}</Match>
    </Switch>
  );
}

function SplitView(props: { split: Split }) {
  const ws = useWorkspace();
  let container!: HTMLDivElement;

  // Pointer capture keeps the drag alive even when the pointer leaves the thin divider.
  const onPointerDown = (event: PointerEvent) => {
    event.preventDefault();
    const divider = event.currentTarget as HTMLElement;
    divider.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const ratio =
        props.split.direction === "row" ? (e.clientX - rect.left) / rect.width : (e.clientY - rect.top) / rect.height;
      ws.setRatio(props.split.id, ratio);
    };
    const up = () => {
      divider.removeEventListener("pointermove", move);
      divider.removeEventListener("pointerup", up);
    };
    divider.addEventListener("pointermove", move);
    divider.addEventListener("pointerup", up);
  };

  return (
    <div ref={container} class={`split split--${props.split.direction}`}>
      <div class="split__child" style={{ flex: `${props.split.ratio} 1 0` }}>
        <LayoutView node={props.split.first} />
      </div>
      <div
        class="split__divider"
        role="separator"
        aria-orientation={props.split.direction === "row" ? "vertical" : "horizontal"}
        onPointerDown={onPointerDown}
      />
      <div class="split__child" style={{ flex: `${1 - props.split.ratio} 1 0` }}>
        <LayoutView node={props.split.second} />
      </div>
    </div>
  );
}

function PaneView(props: { pane: Pane }) {
  const ws = useWorkspace();
  let section!: HTMLElement;
  const focused = () => ws.layout().focused === props.pane.id;
  // PRD: the tab bar hides when only one file is open. With splits, every non-empty pane shows
  // its bar so you can tell which file is where.
  const showTabs = () =>
    props.pane.tabs.length > 1 || (props.pane.tabs.length === 1 && ws.layout().root.kind === "split");

  // An empty pane has no editor to take focus, so the pane itself does. Otherwise keyboard
  // focus would stay on <body>, out of sync with which pane the app thinks is focused.
  createEffect(() => {
    if (focused() && props.pane.active === null) section.focus();
  });

  return (
    <section
      ref={section}
      class="pane"
      classList={{ "pane--focused": focused() }}
      tabIndex={-1}
      onFocusIn={() => ws.focusPane(props.pane.id)}
    >
      <Show when={showTabs()}>
        <TabBar pane={props.pane} />
      </Show>
      <Show when={props.pane.active} fallback={<EmptyPane />}>
        {(path) => (
          <Editor
            path={path()}
            documents={ws.documents}
            focused={focused()}
            onCursorChange={(cursor) => focused() && ws.reportCursor(cursor)}
          />
        )}
      </Show>
    </section>
  );
}

function TabBar(props: { pane: Pane }) {
  const ws = useWorkspace();
  return (
    <div class="tabbar" role="tablist">
      <For each={props.pane.tabs}>
        {(path) => {
          const active = () => props.pane.active === path;
          return (
            <div
              class="tab"
              classList={{ "tab--active": active() }}
              role="tab"
              aria-selected={active()}
              title={path}
              // mousedown would move focus off the editor; the click handler re-focuses the right one.
              onMouseDown={(e) => e.button === 0 && e.preventDefault()}
              onClick={() => ws.activateTab(props.pane.id, path)}
              onAuxClick={(e) => e.button === 1 && ws.closeTab(props.pane.id, path)}
            >
              <span class="tab__dot" style={{ background: `var(${languageForPath(path).accentVar})` }} />
              <span class="tab__title">{basename(path)}</span>
              <button
                class="tab__close"
                aria-label={`Close ${basename(path)}`}
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  ws.closeTab(props.pane.id, path);
                }}
              >
                <CloseIcon />
              </button>
            </div>
          );
        }}
      </For>
    </div>
  );
}

function EmptyPane() {
  const mod = isMac ? "⌘" : "Ctrl";
  return (
    <div class="empty-pane">
      <p>
        <kbd>{mod}+O</kbd> open a file
      </p>
      <p>
        <kbd>{mod}+W</kbd> close this pane
      </p>
    </div>
  );
}

/** Tabler "x" (MIT). Inlined: one icon doesn't justify an icon-library dependency yet. */
function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M18 6l-12 12" />
      <path d="M6 6l12 12" />
    </svg>
  );
}
