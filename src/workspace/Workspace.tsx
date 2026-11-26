import { For, Match, Show, Switch, createEffect, createSignal } from "solid-js";
import { Editor } from "../editor/Editor";
import { FileIcon, FolderIcon } from "../ui/icons";
import { PixelWordmark } from "../ui/PixelWordmark";
import { Keys } from "../ui/Keys";
import { basename, isMac } from "../core/platform";
import { useWorkspace } from "./context";
import { isPinned, type LayoutNode, type Pane, type Split } from "./layout";
import { paneColor } from "./paneColors";
import { ContextMenu, type MenuItem } from "../ui/ContextMenu";
import { CloseMenuIcon, CopyPathIcon, PinIcon } from "../ui/menuIcons";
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
      style={{ "--pane-color": paneColor(props.pane.id) }}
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

// Tabs look the same in every pane; only the pane's colour (pill, count, outline) tells panes apart.
export function TabBar(props: { pane: Pane; inTitleBar?: boolean }) {
  const ws = useWorkspace();
  let strip!: HTMLDivElement;
  const [menu, setMenu] = createSignal<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const split = () => ws.layout().root.kind === "split";
  const countLabel = () => `${props.pane.tabs.length} tab${props.pane.tabs.length === 1 ? "" : "s"}`;

  // Keep the active tab visible however many tabs are open.
  createEffect(() => {
    const active = props.pane.active;
    if (active) strip.querySelector(`[data-path="${CSS.escape(active)}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  });

  const tabMenu = (path: string): MenuItem[] => {
    const pinned = isPinned(props.pane, path);
    const others = props.pane.tabs.filter((t) => t !== path && !isPinned(props.pane, t));
    return [
      { label: pinned ? "Unpin" : "Pin", icon: PinIcon, hint: ws.commandShortcut("tab.pin") ?? "", run: () => ws.togglePin(props.pane.id, path) },
      "separator",
      { label: "Close", icon: CloseMenuIcon, hint: ws.commandShortcut("tab.close") ?? "", run: () => ws.closeTab(props.pane.id, path) },
      ...(others.length > 0
        ? [{ label: "Close Others", icon: CloseMenuIcon, run: () => others.forEach((t) => ws.closeTab(props.pane.id, t)) } as MenuItem]
        : []),
      "separator",
      { label: "Copy Path", icon: CopyPathIcon, run: () => void navigator.clipboard.writeText(path) },
    ];
  };

  const listMenu = (): MenuItem[] =>
    props.pane.tabs.map((path) => ({
      label: basename(path),
      icon: isPinned(props.pane, path) ? PinIcon : () => <FileIcon path={path} />,
      hint: props.pane.active === path ? "●" : "",
      run: () => ws.activateTab(props.pane.id, path),
    }));

  return (
    <div
      class="tabbar"
      classList={{ "tabbar--titlebar": props.inTitleBar === true, "tabbar--split": split() }}
      style={{ "--pane-color": paneColor(props.pane.id) }}
    >
      <div
        ref={strip}
        class="tabbar__strip"
        role="tablist"
        onWheel={(e) => {
          // A plain mouse wheel only scrolls vertically; turn it into sideways scrolling here.
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            strip.scrollLeft += e.deltaY;
            e.preventDefault();
          }
        }}
      >
        <For each={props.pane.tabs}>
          {(path) => {
            const active = () => props.pane.active === path;
            const pinned = () => isPinned(props.pane, path);
            return (
              <div
                class="tab"
                classList={{ "tab--active": active(), "tab--dirty": ws.isDirty(path), "tab--pinned": pinned() }}
                data-path={path}
                role="tab"
                aria-selected={active()}
                title={path}
                onMouseDown={(e) => e.button === 0 && e.preventDefault()}
                onClick={() => ws.activateTab(props.pane.id, path)}
                onAuxClick={(e) => e.button === 1 && !pinned() && ws.closeTab(props.pane.id, path)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setMenu({ x: e.clientX, y: e.clientY, items: tabMenu(path) });
                }}
              >
                <FileIcon path={path} />
                <span class="tab__title">{basename(path)}</span>
                <Show
                  when={!pinned()}
                  fallback={
                    <button
                      class="tab__pin"
                      aria-label={`Unpin ${basename(path)}`}
                      title="Unpin"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        ws.togglePin(props.pane.id, path);
                      }}
                    >
                      <PinGlyph />
                    </button>
                  }
                >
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
                </Show>
              </div>
            );
          }}
        </For>
      </div>
      <Show when={props.inTitleBar}>
        <button
          class="tabbar__count"
          title={`${countLabel()}: show all`}
          aria-label={`${countLabel()}, show all`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setMenu({ x: rect.left, y: rect.bottom + 4, items: listMenu() });
          }}
        >
          {props.pane.tabs.length}
        </button>
      </Show>
      <Show when={menu()}>{(m) => <ContextMenu x={m().x} y={m().y} items={m().items} onClose={() => setMenu(null)} />}</Show>
    </div>
  );
}

function PinGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M9.5 2.5l4 4-2.5 1-2.5 2.5.5 3-1 1-6-6 1-1 3 .5L8.5 5zM5 11l-2.5 2.5" />
    </svg>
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
                <Show when={ws.commandShortcut(id)}>{(combo) => <Keys combo={combo()} />}</Show>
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
