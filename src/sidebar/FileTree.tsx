import { For, Show, onCleanup, onMount } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { isFsError, listDir, onFsChanged, type DirEntry } from "../core/fs";
import { languageForPath } from "../editor/languages";

interface FileTreeProps {
  root: string;
  activePath: string | null;
  onOpen: (path: string) => void;
  onError: (message: string) => void;
}

interface TreeState {
  /** Folder path → its entries. A folder is only listed once it's first expanded (lazy). */
  children: Record<string, DirEntry[] | undefined>;
  expanded: Record<string, boolean>;
}

export function FileTree(props: FileTreeProps) {
  const [tree, setTree] = createStore<TreeState>({ children: {}, expanded: {} });

  async function load(dir: string) {
    try {
      const entries = await listDir(dir);
      // reconcile() diffs the new list against the old one by `path`, keeping unchanged
      // entries as the same objects. Solid's <For> then keeps their rows (and any expanded
      // subfolders) instead of rebuilding the whole level on every file-system event.
      setTree("children", dir, reconcile(entries, { key: "path" }));
    } catch (err) {
      if (isFsError(err) && err.kind === "notFound") {
        setTree("children", dir, undefined); // folder was deleted: forget it
      } else {
        props.onError(isFsError(err) ? err.message : String(err));
      }
    }
  }

  function toggle(dir: string) {
    const open = !tree.expanded[dir];
    setTree("expanded", dir, open);
    if (open && !tree.children[dir]) void load(dir);
  }

  onMount(() => {
    void load(props.root);
    // Re-list only folders we've already loaded; the rest will be read fresh when expanded.
    const unlisten = onFsChanged((dirs) => {
      for (const dir of dirs) if (tree.children[dir]) void load(dir);
    });
    onCleanup(() => void unlisten.then((stop) => stop()));
  });

  function Level(levelProps: { dir: string; depth: number }) {
    return (
      <For each={tree.children[levelProps.dir] ?? []}>
        {(entry) => (
          <>
            <div
              class="tree-row"
              classList={{ "tree-row--active": entry.path === props.activePath }}
              style={{ "padding-left": `${8 + levelProps.depth * 12}px` }}
              role="treeitem"
              aria-expanded={entry.isDir ? Boolean(tree.expanded[entry.path]) : undefined}
              aria-level={levelProps.depth + 1}
              title={entry.path}
              onClick={() => (entry.isDir ? toggle(entry.path) : props.onOpen(entry.path))}
            >
              <Show
                when={entry.isDir}
                fallback={<span class="tree-row__dot" style={{ background: `var(${languageForPath(entry.name).accentVar})` }} />}
              >
                <ChevronIcon open={Boolean(tree.expanded[entry.path])} />
              </Show>
              <span class="tree-row__name">{entry.name}</span>
            </div>
            <Show when={entry.isDir && tree.expanded[entry.path]}>
              <Level dir={entry.path} depth={levelProps.depth + 1} />
            </Show>
          </>
        )}
      </For>
    );
  }

  return (
    <div class="filetree" role="tree">
      <Level dir={props.root} depth={0} />
    </div>
  );
}

/** Tabler "chevron-right" (MIT), rotated when open. */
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
