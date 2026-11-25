import { For, Match, Show, Switch, createEffect } from "solid-js";
import { Editor } from "../editor/Editor";
import { FileIcon, FolderIcon } from "../ui/icons";
import { PixelWordmark } from "../ui/PixelWordmark";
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

  createEffect(() => {
    if (focused() && props.pane.active === null) section.focus();
  });

  return (
    <section
      ref={section}
      class="pane"
      classList={{ "pane--focused": focused(), "pane--split": ws.layout().root.kind === "split" }}
      tabIndex={-1}
      onFocusIn={() => ws.focusPane(props.pane.id)}
    >
      <Show when={props.pane.active} fallback={!ws.ready() ? null : ws.layout().root.kind === "pane" && !ws.hasWorkspace() ? <Welcome /> : <EmptyPane />}>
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

// paneNumber is set when the layout is split: the pill changes shape and the count names the pane.
export function TabBar(props: { pane: Pane; inTitleBar?: boolean; paneNumber?: number }) {
  const ws = useWorkspace();
  const split = () => props.paneNumber !== undefined;
  const countLabel = () => {
    const n = props.pane.tabs.length;
    const tabs = `${n} tab${n === 1 ? "" : "s"}`;
    return split() ? `Pane ${props.paneNumber}, ${tabs}` : tabs;
  };
  return (
    <div class="tabbar" classList={{ "tabbar--titlebar": props.inTitleBar === true, "tabbar--split": split() }} role="tablist">
      <For each={props.pane.tabs}>
        {(path) => {
          const active = () => props.pane.active === path;
          return (
            <div
              class="tab"
              classList={{ "tab--active": active(), "tab--dirty": ws.isDirty(path) }}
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
                <span class="tab__dirty" aria-hidden="true" />
                <CloseIcon />
              </button>
            </div>
          );
        }}
      </For>
      <Show when={props.inTitleBar}>
        <span class="tabbar__count" title={countLabel()} aria-label={countLabel()}>
          {split() ? `${props.paneNumber} · ${props.pane.tabs.length}` : props.pane.tabs.length}
        </span>
      </Show>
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

const WELCOME_ACTIONS = ["folder.open", "file.open", "commandPalette.show"] as const;

const RECENT_LIMIT = 5;

function Welcome() {
  const ws = useWorkspace();
  const folders = () => ws.recentFolders().slice(0, RECENT_LIMIT);
  const files = () => ws.recentFiles().slice(0, RECENT_LIMIT);
  const parentOf = (path: string) => path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")));

  return (
    <div class="welcome">
      <h1 class="welcome__title">
        <PixelWordmark text="h3nd0" pixel={5} />
      </h1>
      <p class="welcome__tagline">The editor is just for code. Agents knock; you review.</p>
      <div class="welcome__stack">
        <section class="welcome__section" aria-labelledby="welcome-start">
          <h2 id="welcome-start" class="welcome__heading">Start</h2>
          <For each={WELCOME_ACTIONS}>
            {(id) => (
              <button class="welcome__action" onClick={() => ws.runCommand(id)}>
                <span>{ws.commandTitle(id)}</span>
                <kbd>{ws.commandShortcut(id) ?? ""}</kbd>
              </button>
            )}
          </For>
        </section>
        <Show when={folders().length > 0 || files().length > 0}>
          <section class="welcome__section" aria-labelledby="welcome-recent">
            <h2 id="welcome-recent" class="welcome__heading">Recent</h2>
            <For each={folders()}>
              {(folder) => (
                <button class="welcome__recent" title={folder} onClick={() => ws.openRecentFolder(folder)}>
                  <FolderIcon open={false} />
                  <span class="welcome__recent-name">{basename(folder)}</span>
                  <span class="welcome__recent-where">{parentOf(folder)}</span>
                </button>
              )}
            </For>
            <For each={files()}>
              {(file) => (
                <button class="welcome__recent" title={file.path} onClick={() => ws.openRecentFile(file)}>
                  <FileIcon path={file.path} />
                  <span class="welcome__recent-name">{basename(file.path)}</span>
                  <span class="welcome__recent-where">{basename(file.folder)}</span>
                </button>
              )}
            </For>
          </section>
        </Show>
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
