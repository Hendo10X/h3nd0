import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount } from "solid-js";
import { fuzzyFilter } from "./fuzzy";
import { FileIcon, FolderIcon } from "../ui/icons";
import { Keys } from "../ui/Keys";
import { highlight, positionsToRanges } from "./highlight";
import "./search.css";

const MAX_RESULTS = 50;

export interface QuickOpenItem {
  label: string;
  path: string;
  hint?: string;
}

interface QuickOpenProps {
  mode: "files" | "commands" | "folders";
  placeholder?: string;
  items: readonly QuickOpenItem[];
  loading: boolean;
  onPick: (item: QuickOpenItem) => void;
  onClose: () => void;
}

export function QuickOpen(props: QuickOpenProps) {
  let input!: HTMLInputElement;
  const [query, setQuery] = createSignal("");
  const [selected, setSelected] = createSignal(0);

  const placeholder = () =>
    props.placeholder ?? (props.mode === "files" ? "Go to file" : props.mode === "folders" ? "Choose a folder" : "Run a command");
  // Files rank shortest-first even unfiltered; commands keep the caller's alphabetical order.
  const results = createMemo(() =>
    props.mode === "commands" && !query().trim()
      ? props.items.slice(0, MAX_RESULTS).map((item) => ({ item, match: { score: 0, positions: [] as number[] } }))
      : fuzzyFilter(query(), props.items, (item) => item.label, MAX_RESULTS),
  );
  createEffect(on(query, () => setSelected(0), { defer: true }));

  const restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  onMount(() => input.focus());
  onCleanup(() => restoreFocus?.isConnected && restoreFocus.focus());

  const pick = (index: number) => {
    const result = results()[index];
    if (!result) return;
    props.onClose();
    props.onPick(result.item);
  };

  const move = (delta: number) => {
    const count = results().length;
    if (count > 0) setSelected((i) => (i + delta + count) % count);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown") move(1);
    else if (event.key === "ArrowUp") move(-1);
    else if (event.key === "Enter") pick(selected());
    else if (event.key === "Escape") props.onClose();
    else return;
    event.preventDefault();
  };

  return (
    <div class="palette-backdrop" onMouseDown={() => props.onClose()}>
      <div
        class="palette"
        role="dialog"
        aria-label={placeholder()}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={input}
          class="palette__input"
          placeholder={placeholder()}
          spellcheck={false}
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={`palette-item-${selected()}`}
          value={query()}
          onInput={(e) => setQuery(e.currentTarget.value)}
          onKeyDown={onKeyDown}
          onBlur={() => props.onClose()}
        />
        <ul id="palette-list" class="palette__list" role="listbox">
          <For each={results()}>
            {(result, index) => {
              const label = result.item.label;
              const isFile = props.mode !== "commands";
              const nameStart = isFile ? Math.max(label.lastIndexOf("/"), label.lastIndexOf("\\")) + 1 : 0;
              const name = label.slice(nameStart);
              const dir = label.slice(0, Math.max(0, nameStart - 1));
              const positions = result.match.positions;
              let row!: HTMLLIElement;
              createEffect(() => index() === selected() && row.scrollIntoView({ block: "nearest" }));
              return (
                <li
                  ref={row}
                  id={`palette-item-${index()}`}
                  class="palette__item"
                  classList={{ "palette__item--selected": index() === selected() }}
                  role="option"
                  aria-selected={index() === selected()}
                  onMouseMove={() => setSelected(index())}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(index())}
                >
                  <Show when={isFile}>
                    {props.mode === "folders" ? <FolderIcon open={false} /> : <FileIcon path={label} />}
                  </Show>
                  <span class="palette__name">{highlight(name, positionsToRanges(positions, nameStart, name.length))}</span>
                  <Show when={isFile}>
                    <span class="palette__dir">{highlight(dir, positionsToRanges(positions, 0, dir.length))}</span>
                  </Show>
                  <Show when={result.item.hint}>{(hint) => <Keys class="palette__hint" combo={hint()} />}</Show>
                </li>
              );
            }}
          </For>
        </ul>
        <Show when={results().length === 0}>
          <p class="palette__empty">
            {props.loading ? "Indexing files…" : `No matching ${props.mode}`}
          </p>
        </Show>
      </div>
    </div>
  );
}
