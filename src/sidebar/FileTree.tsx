import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { createEntry, isFsError, listDir, moveEntry, onFsChanged, renameEntry, trashEntry, type DirEntry } from "../core/fs";
import { basename, isMac, isWithin } from "../core/platform";
import { formatKey } from "../commands/keybindings";
import {
  CollapseIcon,
  CopyPathIcon,
  CutIcon,
  MoveIcon,
  NewFileIcon,
  NewFolderIcon,
  PasteIcon,
  RenameIcon,
  TrashIcon,
} from "../ui/menuIcons";
import { ContextMenu, type MenuItem } from "../ui/ContextMenu";
import type { DialogRequest } from "../ui/Dialog";
import { FileIcon, FolderIcon } from "../ui/icons";
import { moveSelection, rowFor, targetDir, visibleRows, type Draft } from "./treeModel";

type Ask = <T extends string>(request: Omit<DialogRequest<T>, "resolve">) => Promise<T | null>;

interface FileTreeProps {
  root: string;
  title: string;
  activePath: string | null;
  onOpen: (path: string) => void;
  onError: (message: string) => void;
  ask: Ask;
  // False when unsaved edits live under this path; renaming or deleting it would lose them.
  canChange: (path: string) => boolean;
  onRenamed: (oldPath: string, newPath: string) => void;
  onDeleted: (path: string) => void;
  onMoved: (oldPath: string, newPath: string) => void;
  onSelect: (path: string | null) => void;
  onMoveToFolder: (path: string) => void;
  // Bumped by Ctrl+N / Ctrl+Shift+N from anywhere in the app.
  createRequest: { isDir: boolean; n: number } | null;
}

const DRAG_TYPE = "application/x-h3nd0-path";

interface TreeState {
  children: Record<string, DirEntry[] | undefined>;
  expanded: Record<string, boolean>;
}

const TRASH = isMac ? "Trash" : "Recycle Bin";

export function FileTree(props: FileTreeProps) {
  let container!: HTMLDivElement;
  const [tree, setTree] = createStore<TreeState>({ children: {}, expanded: {} });
  const [selected, setSelected] = createSignal<string | null>(null);
  const [draft, setDraft] = createSignal<Draft | null>(null);
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const [menu, setMenu] = createSignal<{ x: number; y: number; path: string | null } | null>(null);
  const [cut, setCut] = createSignal<string | null>(null);
  const [dropTarget, setDropTarget] = createSignal<string | null>(null);
  let dragged: string | null = null;

  const rows = createMemo(() => visibleRows(props.root, tree.children, tree.expanded, draft()));
  const message = (err: unknown) => (isFsError(err) ? err.message : String(err));

  async function load(dir: string) {
    try {
      const entries = await listDir(dir);
      setTree("children", dir, reconcile(entries, { key: "path" }));
    } catch (err) {
      if (isFsError(err) && err.kind === "notFound") setTree("children", dir, undefined);
      else props.onError(message(err));
    }
  }

  function setExpanded(dir: string, open: boolean) {
    setTree("expanded", dir, open);
    if (open && !tree.children[dir]) void load(dir);
  }

  onMount(() => {
    void load(props.root);
    const unlisten = onFsChanged(({ dirs }) => {
      for (const dir of dirs) if (tree.children[dir]) void load(dir);
    });
    onCleanup(() => void unlisten.then((stop) => stop()));
  });

  // Keep the selected row in view as the arrow keys move it.
  createEffect(() => {
    const path = selected();
    if (path) container.querySelector(`[data-path="${CSS.escape(path)}"]`)?.scrollIntoView({ block: "nearest" });
  });

  createEffect(on(selected, (path) => props.onSelect(path)));
  createEffect(
    on(
      () => props.createRequest,
      (request) => {
        if (request) startCreate(request.isDir);
      },
      { defer: true },
    ),
  );

  async function move(path: string, destDir: string) {
    if (path === destDir || isWithin(destDir, path) || rowFor(rows(), path)?.parent === destDir) return;
    if (!props.canChange(path)) return;
    const from = rowFor(rows(), path)?.parent ?? props.root;
    try {
      const moved = await moveEntry(path, destDir);
      setCut(null);
      if (destDir !== props.root) setExpanded(destDir, true);
      await Promise.all([load(from), load(destDir)]);
      setSelected(moved);
      props.onMoved(path, moved);
    } catch (err) {
      props.onError(message(err));
    }
  }

  // Where a drop lands: onto a folder means into it; onto a file means beside it.
  const dropDirFor = (path: string | null) => {
    const row = rowFor(rows(), path);
    if (!row) return props.root;
    return row.entry.isDir ? row.entry.path : row.parent;
  };

  function startCreate(isDir: boolean, dir = targetDir(rows(), selected(), props.root)) {
    if (dir !== props.root) setExpanded(dir, true);
    setRenaming(null);
    setDraft({ dir, isDir });
  }

  async function finishCreate(name: string) {
    const current = draft();
    setDraft(null);
    container.focus();
    if (!current || !name.trim()) return;
    try {
      const path = await createEntry(current.dir, name.trim(), current.isDir);
      await load(current.dir);
      setSelected(path);
      if (!current.isDir) props.onOpen(path);
    } catch (err) {
      props.onError(message(err));
    }
  }

  function startRename(path: string | null) {
    if (!path || path === props.root) return;
    if (!props.canChange(path)) return;
    setDraft(null);
    setRenaming(path);
  }

  async function finishRename(path: string, name: string) {
    setRenaming(null);
    container.focus();
    const trimmed = name.trim();
    if (!trimmed || trimmed === basename(path)) return;
    const parent = rowFor(rows(), path)?.parent ?? props.root;
    try {
      const renamed = await renameEntry(path, trimmed);
      await load(parent);
      setSelected(renamed);
      props.onRenamed(path, renamed);
    } catch (err) {
      props.onError(message(err));
    }
  }

  async function trash(path: string | null) {
    if (!path || path === props.root) return;
    if (!props.canChange(path)) return;
    const row = rowFor(rows(), path);
    const choice = await props.ask({
      title: `Move “${basename(path)}” to the ${TRASH}?`,
      body: row?.entry.isDir ? `The folder and everything in it can be restored from the ${TRASH}.` : `You can restore it from the ${TRASH}.`,
      buttons: [
        { id: "cancel", label: "Cancel" },
        { id: "trash", label: `Move to ${TRASH}`, tone: "primary" },
      ],
    });
    if (choice !== "trash") return;
    try {
      await trashEntry(path);
      setSelected(moveSelection(rows(), path, 1) === path ? moveSelection(rows(), path, -1) : moveSelection(rows(), path, 1));
      await load(row?.parent ?? props.root);
      props.onDeleted(path);
    } catch (err) {
      props.onError(message(err));
    }
  }

  function activate(path: string) {
    const row = rowFor(rows(), path);
    if (!row) return;
    if (row.entry.isDir) setExpanded(path, !tree.expanded[path]);
    else props.onOpen(path);
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== container) return;
    const path = selected();
    const row = rowFor(rows(), path);
    const mod = isMac ? event.metaKey : event.ctrlKey;
    if (mod && !event.shiftKey && !event.altKey && (event.key === "x" || event.key === "X")) {
      if (path) setCut(path);
      event.preventDefault();
      return;
    }
    if (mod && !event.shiftKey && !event.altKey && (event.key === "v" || event.key === "V")) {
      const source = cut();
      if (source) void move(source, targetDir(rows(), path, props.root));
      event.preventDefault();
      return;
    }
    switch (event.key) {
      case "Escape":
        setCut(null);
        break;
      case "ArrowDown":
        setSelected(moveSelection(rows(), path, 1));
        break;
      case "ArrowUp":
        setSelected(moveSelection(rows(), path, -1));
        break;
      case "Home":
        setSelected(moveSelection(rows(), null, 1));
        break;
      case "End":
        setSelected(moveSelection(rows(), null, -1));
        break;
      case "ArrowRight":
        if (row?.entry.isDir && !tree.expanded[row.entry.path]) setExpanded(row.entry.path, true);
        else if (row?.entry.isDir) setSelected(moveSelection(rows(), path, 1));
        break;
      case "ArrowLeft":
        if (row?.entry.isDir && tree.expanded[row.entry.path]) setExpanded(row.entry.path, false);
        else if (row && row.parent !== props.root) setSelected(row.parent);
        break;
      case "Enter":
        if (path) activate(path);
        break;
      case "F2":
        startRename(path);
        break;
      case "Delete":
        void trash(path);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const menuItems = (path: string | null): MenuItem[] => {
    const row = rowFor(rows(), path);
    const dir = row ? (row.entry.isDir ? row.entry.path : row.parent) : props.root;
    const pending = cut();
    const items: MenuItem[] = [
      { label: "New File…", icon: NewFileIcon, hint: formatKey("Mod+N"), run: () => startCreate(false, dir) },
      { label: "New Folder…", icon: NewFolderIcon, hint: formatKey("Mod+Shift+N"), run: () => startCreate(true, dir) },
    ];
    if (row || pending) items.push("separator");
    if (row) items.push({ label: "Cut", icon: CutIcon, hint: formatKey("Mod+X"), run: () => setCut(row.entry.path) });
    if (pending) items.push({ label: `Paste “${basename(pending)}”`, icon: PasteIcon, hint: formatKey("Mod+V"), run: () => void move(pending, dir) });
    if (row) {
      items.push(
        { label: "Move to Folder…", icon: MoveIcon, hint: formatKey("Mod+Alt+M"), run: () => props.onMoveToFolder(row.entry.path) },
        { label: "Rename…", icon: RenameIcon, hint: "F2", run: () => startRename(row.entry.path) },
        { label: "Copy Path", icon: CopyPathIcon, run: () => void navigator.clipboard.writeText(row.entry.path) },
        "separator",
        { label: `Move to ${TRASH}`, icon: TrashIcon, hint: "Delete", danger: true, run: () => void trash(row.entry.path) },
      );
    } else {
      items.push("separator", { label: "Collapse Folders", icon: CollapseIcon, run: () => setTree("expanded", reconcile({})) });
    }
    return items;
  };

  return (
    <div class="filetree-wrap">
      <div class="filetree__folder" title={props.root}>
        <FolderIcon open />
        <span class="filetree__folder-name">{props.title}</span>
      </div>
      <div
        ref={container}
        class="filetree"
        role="tree"
        aria-label={`Files in ${props.title}`}
        tabIndex={0}
        aria-activedescendant={selected() ? `tree-${selected()}` : undefined}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu({ x: e.clientX, y: e.clientY, path: null });
        }}
        onDragOver={(e) => {
          if (!dragged || !e.dataTransfer?.types.includes(DRAG_TYPE)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          setDropTarget(props.root);
        }}
        onDragLeave={(e) => {
          if (e.target === container) setDropTarget(null);
        }}
        onDrop={(e) => {
          e.preventDefault();
          const source = dragged;
          const dest = dropTarget();
          setDropTarget(null);
          if (source && dest) void move(source, dest);
        }}
      >
        <For each={rows()}>
          {(row) =>
            row.kind === "draft" ? (
              <div class="tree-row tree-row--editing" style={{ "padding-left": `${8 + row.depth * 12}px` }}>
                <span class="tree-row__spacer" />
                {row.isDir ? <FolderIcon open={false} /> : <FileIcon path="" />}
                <NameInput initial="" onDone={(name) => void finishCreate(name)} />
              </div>
            ) : (
              <div
                id={`tree-${row.entry.path}`}
                data-path={row.entry.path}
                class="tree-row"
                classList={{
                  "tree-row--active": row.entry.path === props.activePath,
                  "tree-row--selected": row.entry.path === selected(),
                  "tree-row--cut": row.entry.path === cut(),
                  "tree-row--drop": row.entry.isDir && row.entry.path === dropTarget(),
                }}
                draggable={renaming() !== row.entry.path}
                onDragStart={(e) => {
                  dragged = row.entry.path;
                  e.dataTransfer?.setData(DRAG_TYPE, row.entry.path);
                  if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
                }}
                onDragEnd={() => {
                  dragged = null;
                  setDropTarget(null);
                }}
                onDragOver={(e) => {
                  if (!dragged) return;
                  const dest = dropDirFor(row.entry.path);
                  if (dest === dragged || isWithin(dest, dragged)) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
                  setDropTarget(dest);
                }}
                style={{ "padding-left": `${8 + row.depth * 12}px` }}
                role="treeitem"
                aria-selected={row.entry.path === selected()}
                aria-expanded={row.entry.isDir ? Boolean(tree.expanded[row.entry.path]) : undefined}
                aria-level={row.depth + 1}
                title={row.entry.path}
                onClick={() => {
                  setSelected(row.entry.path);
                  activate(row.entry.path);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelected(row.entry.path);
                  setMenu({ x: e.clientX, y: e.clientY, path: row.entry.path });
                }}
              >
                <Show
                  when={row.entry.isDir}
                  fallback={
                    <>
                      <span class="tree-row__spacer" />
                      <FileIcon path={row.entry.name} />
                    </>
                  }
                >
                  <ChevronIcon open={Boolean(tree.expanded[row.entry.path])} />
                  <FolderIcon open={Boolean(tree.expanded[row.entry.path])} />
                </Show>
                <Show when={renaming() === row.entry.path} fallback={<span class="tree-row__name">{row.entry.name}</span>}>
                  <NameInput initial={row.entry.name} onDone={(name) => void finishRename(row.entry.path, name)} />
                </Show>
              </div>
            )
          }
        </For>
      </div>
      <Show when={menu()}>
        {(m) => <ContextMenu x={m().x} y={m().y} items={menuItems(m().path)} onClose={() => setMenu(null)} />}
      </Show>
    </div>
  );
}

// Enter or leaving the field commits; Escape cancels by committing the original name.
function NameInput(props: { initial: string; onDone: (name: string) => void }) {
  let input!: HTMLInputElement;
  let done = false;
  const finish = (name: string) => {
    if (done) return;
    done = true;
    props.onDone(name);
  };
  onMount(() => {
    input.focus();
    const dot = props.initial.lastIndexOf(".");
    // Select the name without its extension, as file managers do.
    input.setSelectionRange(0, dot > 0 ? dot : props.initial.length);
  });
  return (
    <input
      ref={input}
      class="tree-row__input"
      value={props.initial}
      spellcheck={false}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(e.currentTarget.value);
        else if (e.key === "Escape") finish(props.initial);
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}

function ChevronIcon(props: { open: boolean }) {
  return (
    <svg
      class="tree-row__chevron"
      classList={{ "tree-row__chevron--open": props.open }}
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6l6 6l-6 6" />
    </svg>
  );
}
