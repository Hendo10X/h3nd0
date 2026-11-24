import { Show, createSignal } from "solid-js";
import type { WorkspaceInfo } from "../core/fs";
import { formatKey } from "../commands/keybindings";
import { FileTree } from "./FileTree";
import "./sidebar.css";

export const SIDEBAR_MIN_WIDTH = 160;
export const SIDEBAR_MAX_WIDTH = 600;

interface SidebarProps {
  open: boolean;
  width: number;
  onResize: (width: number) => void;
  workspace: WorkspaceInfo | null;
  activePath: string | null;
  onOpenFolder: () => void;
  onOpenFile: (path: string) => void;
  onError: (message: string) => void;
}

/**
 * Hidden by default (PRD: launch state is editor + status bar only). Slides in from the left
 * and remembers its width while the app runs.
 */
export function Sidebar(props: SidebarProps) {
  const [dragging, setDragging] = createSignal(false);

  const onPointerDown = (event: PointerEvent) => {
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    setDragging(true); // turns off the width transition, so the edge follows the pointer exactly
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
      // `inert` takes a closed sidebar out of Tab order and away from screen readers.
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
            <>
              <header class="sidebar__header" title={workspace().root}>
                {workspace().name}
              </header>
              {/* Keyed on root: opening another folder builds a fresh tree, not a patched one. */}
              <Show when={workspace().root} keyed>
                {(root) => (
                  <FileTree root={root} activePath={props.activePath} onOpen={props.onOpenFile} onError={props.onError} />
                )}
              </Show>
            </>
          )}
        </Show>
      </div>
      <div class="sidebar__resize" role="separator" aria-orientation="vertical" onPointerDown={onPointerDown} />
    </aside>
  );
}
