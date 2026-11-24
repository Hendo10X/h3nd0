import { For, Show, onCleanup, onMount } from "solid-js";
import { createStore, reconcile } from "solid-js/store";
import { isFsError, listDir, onFsChanged, type DirEntry } from "../core/fs";
import { FileIcon, FolderIcon } from "../ui/icons";

interface FileTreeProps {
  root: string;
  activePath: string | null;
  onOpen: (path: string) => void;
  onError: (message: string) => void;
}

interface TreeState {
  children: Record<string, DirEntry[] | undefined>;
  expanded: Record<string, boolean>;
}

// TODO: keyboard navigation (arrows, Enter).
export function FileTree(props: FileTreeProps) {
  const [tree, setTree] = createStore<TreeState>({ children: {}, expanded: {} });

  async function load(dir: string) {
    try {
      const entries = await listDir(dir);
      setTree("children", dir, reconcile(entries, { key: "path" }));
    } catch (err) {
      if (isFsError(err) && err.kind === "notFound") {
        setTree("children", dir, undefined);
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
                fallback={
                  <>
                    <span class="tree-row__spacer" />
                    <FileIcon path={entry.name} />
                  </>
                }
              >
                <ChevronIcon open={Boolean(tree.expanded[entry.path])} />
                <FolderIcon open={Boolean(tree.expanded[entry.path])} />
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
