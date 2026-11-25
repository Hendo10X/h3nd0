import { Show, createSignal } from "solid-js";
import type { WorkspaceInfo } from "../core/fs";
import { formatKey } from "../commands/keybindings";
import type { RevealTarget } from "../editor/Editor";
import { SearchPanel } from "../search/SearchPanel";
import { FileTree } from "./FileTree";
import type { DialogRequest } from "../ui/Dialog";
import "./sidebar.css";

export const SIDEBAR_MIN_WIDTH = 160;
export const SIDEBAR_MAX_WIDTH = 600;

export type SidebarView = "files" | "search";

interface SidebarProps {
  open: boolean;
  width: number;
  onResize: (width: number) => void;
  workspace: WorkspaceInfo | null;
  activePath: string | null;
  onOpenFolder: () => void;
  onOpenFile: (path: string) => void;
  onError: (message: string) => void;
  view: SidebarView;
  onViewChange: (view: SidebarView) => void;
  searchFocusRequest: number;
  onReveal: (target: RevealTarget) => void;
  ask: <T extends string>(request: Omit<DialogRequest<T>, "resolve">) => Promise<T | null>;
  canChange: (path: string) => boolean;
  onRenamed: (oldPath: string, newPath: string) => void;
  onDeleted: (path: string) => void;
  onMoved: (oldPath: string, newPath: string) => void;
  onSelect: (path: string | null) => void;
  onMoveToFolder: (path: string) => void;
  createRequest: { isDir: boolean; n: number } | null;
}

export function Sidebar(props: SidebarProps) {
  const [dragging, setDragging] = createSignal(false);

  const onPointerDown = (event: PointerEvent) => {
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    setDragging(true);
    const move = (e: PointerEvent) =>
      props.onResize(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, e.clientX)));
    const up = () => {
      setDragging(false);
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  };

  return (
    <aside
      class="sidebar"
      classList={{ "sidebar--open": props.open, "sidebar--dragging": dragging() }}
      style={{ "--sidebar-width": `${props.width}px` }}
      aria-hidden={!props.open}
      {...{ inert: !props.open ? true : undefined }}
    >
      <div class="sidebar__inner">
        <Show
          when={props.workspace}
          fallback={
            <div class="sidebar__empty">
              <p>No folder open</p>
              <button class="button" onClick={() => props.onOpenFolder()}>
                Open Folder
              </button>
              <p class="sidebar__hint">{formatKey("Mod+K Mod+O")}</p>
            </div>
          }
        >
          {(workspace) => (
            <Show when={workspace().root} keyed>
              {(root) => (
                <>
                  <div class="sidebar__tabs" role="tablist">
                    <ViewTab view="files" label="Explorer" current={props.view} onSelect={props.onViewChange} />
                    <ViewTab view="search" label="Search" current={props.view} onSelect={props.onViewChange} />
                  </div>
                  <div class="sidebar__view" hidden={props.view !== "files"}>
                    <FileTree
                      root={root}
                      title={workspace().name}
                      activePath={props.activePath}
                      onOpen={props.onOpenFile}
                      onError={props.onError}
                      ask={props.ask}
                      canChange={props.canChange}
                      onRenamed={props.onRenamed}
                      onDeleted={props.onDeleted}
                      onMoved={props.onMoved}
                      onSelect={props.onSelect}
                      onMoveToFolder={props.onMoveToFolder}
                      createRequest={props.createRequest}
                    />
                  </div>
                  <div class="sidebar__view" hidden={props.view !== "search"}>
                    <SearchPanel focusRequest={props.searchFocusRequest} onReveal={props.onReveal} />
                  </div>
                </>
              )}
            </Show>
          )}
        </Show>
      </div>
      <div class="sidebar__resize" role="separator" aria-orientation="vertical" onPointerDown={onPointerDown} />
    </aside>
  );
}

function ViewTab(props: { view: SidebarView; label: string; current: SidebarView; onSelect: (view: SidebarView) => void }) {
  return (
    <button
      class="sidebar__tab"
      classList={{ "sidebar__tab--active": props.current === props.view }}
      role="tab"
      aria-selected={props.current === props.view}
      onClick={() => props.onSelect(props.view)}
    >
      {props.label}
    </button>
  );
}
