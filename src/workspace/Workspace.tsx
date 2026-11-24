import { For, Match, Show, Switch, createEffect } from "solid-js";
import { Editor } from "../editor/Editor";
import { FileIcon } from "../ui/icons";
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
  const showTabs = () =>
    props.pane.tabs.length > 1 || (props.pane.tabs.length === 1 && ws.layout().root.kind === "split");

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
      <Show when={props.pane.active} fallback={ws.layout().root.kind === "pane" ? <Welcome /> : <EmptyPane />}>
        {(path) => (
          <Editor
            path={path()}
            documents={ws.documents}
            focused={focused()}
            reveal={ws.reveal()}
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
              onMouseDown={(e) => e.button === 0 && e.preventDefault()}
              onClick={() => ws.activateTab(props.pane.id, path)}
              onAuxClick={(e) => e.button === 1 && ws.closeTab(props.pane.id, path)}
            >
              <FileIcon path={path} />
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

const WELCOME_ACTIONS = {
  noFolder: ["folder.open", "file.open"],
  withFolder: ["quickOpen.show", "search.show", "file.open"],
} as const;

function Welcome() {
  const ws = useWorkspace();
  const actions = () => (ws.hasWorkspace() ? WELCOME_ACTIONS.withFolder : WELCOME_ACTIONS.noFolder);
  return (
    <div class="welcome">
      <svg class="welcome__mark" width="44" height="44" viewBox="18 18 64 64" aria-hidden="true">
        <path
          fill-rule="evenodd"
          fill="currentColor"
          d="M28 18 H52 A10 10 0 0 1 62 28 V52 A10 10 0 0 1 52 62 H28 A10 10 0 0 1 18 52 V28 A10 10 0 0 1 28 18 Z M48 38 H72 A10 10 0 0 1 82 48 V72 A10 10 0 0 1 72 82 H48 A10 10 0 0 1 38 72 V48 A10 10 0 0 1 48 38 Z"
        />
      </svg>
      <h1 class="welcome__title">h3nd0</h1>
      <p class="welcome__tagline">The editor is just for code. Agents knock; you review.</p>
      <div class="welcome__actions">
        <For each={actions()}>
          {(id) => (
            <button class="welcome__action" onClick={() => ws.runCommand(id)}>
              <span>{ws.commandTitle(id)}</span>
              <kbd>{ws.commandShortcut(id) ?? ""}</kbd>
            </button>
          )}
        </For>
      </div>
    </div>
  );
}

function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
      stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M18 6l-12 12" />
      <path d="M6 6l12 12" />
    </svg>
  );
}
