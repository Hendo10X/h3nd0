import { For, Show, createSignal, onCleanup } from "solid-js";
import { nextEntry, type Menu } from "./menu";

interface AppMenuProps {
  menus: readonly Menu[];
  titleFor: (command: string) => string;
  shortcutFor: (command: string) => string | null;
  onRun: (command: string) => void;
}

type Area = "top" | "sub";

export function AppMenu(props: AppMenuProps) {
  let root!: HTMLDivElement;
  let panel: HTMLDivElement | undefined;
  let restoreFocus: HTMLElement | null = null;

  const [open, setOpen] = createSignal(false);
  const [top, setTop] = createSignal(-1);
  const [item, setItem] = createSignal(-1);
  const [area, setArea] = createSignal<Area>("top");

  const onOutside = (event: MouseEvent) => {
    if (!root.contains(event.target as Node)) close();
  };

  function show() {
    restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setTop(-1);
    setItem(-1);
    setArea("top");
    setOpen(true);
    document.addEventListener("mousedown", onOutside, true);
    queueMicrotask(() => panel?.focus());
  }

  function close() {
    if (!open()) return;
    setOpen(false);
    document.removeEventListener("mousedown", onOutside, true);
    if (restoreFocus?.isConnected) restoreFocus.focus();
  }
  onCleanup(() => document.removeEventListener("mousedown", onOutside, true));

  function run(command: string) {
    close();
    props.onRun(command);
  }

  const entriesOf = (index: number) => props.menus[index]?.entries ?? [];

  function enterSub(index: number) {
    setTop(index);
    setArea("sub");
    setItem(nextEntry(entriesOf(index), -1, 1));
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const count = props.menus.length;
    const t = top();
    if (area() === "top") {
      if (event.key === "ArrowDown") setTop((t + 1) % count);
      else if (event.key === "ArrowUp") setTop(t <= 0 ? count - 1 : t - 1);
      else if ((event.key === "ArrowRight" || event.key === "Enter") && t >= 0) enterSub(t);
      else if (event.key === "Escape") close();
      else return;
    } else {
      const entries = entriesOf(t);
      if (event.key === "ArrowDown") setItem((i) => nextEntry(entries, i, 1));
      else if (event.key === "ArrowUp") setItem((i) => nextEntry(entries, i < 0 ? entries.length : i, -1));
      else if (event.key === "ArrowRight") enterSub((t + 1) % count);
      else if (event.key === "ArrowLeft" || event.key === "Escape") {
        setArea("top");
        setItem(-1);
      } else if (event.key === "Enter") {
        const entry = entries[item()];
        if (entry?.kind === "command") run(entry.command);
      } else return;
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div ref={root} class="app-menu">
      <button
        class="titlebar__button"
        classList={{ "titlebar__button--active": open() }}
        aria-label="Application menu"
        aria-haspopup="menu"
        aria-expanded={open()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => (open() ? close() : show())}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
        </svg>
      </button>
      <Show when={open()}>
        <div ref={panel} class="app-menu__panel" role="menu" aria-label="Application menu" tabIndex={-1} onKeyDown={onKeyDown}>
          <For each={props.menus}>
            {(menu, index) => {
              const active = () => top() === index();
              return (
                <div
                  class="app-menu__row"
                  classList={{ "app-menu__row--active": active() }}
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={active()}
                  onMouseEnter={() => {
                    setTop(index());
                    setArea("top");
                    setItem(-1);
                  }}
                  onMouseDown={(e) => e.preventDefault()}
                >
                  <span class="app-menu__label">{menu.label}</span>
                  <svg class="app-menu__chevron" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" stroke-width="1.3" />
                  </svg>
                  <Show when={active()}>
                    <div class="app-menu__panel app-menu__sub" role="menu" aria-label={menu.label}>
                      <For each={menu.entries}>
                        {(entry, j) =>
                          entry.kind === "separator" ? (
                            <div class="app-menu__separator" role="separator" />
                          ) : (
                            <div
                              class="app-menu__row"
                              classList={{ "app-menu__row--active": area() === "sub" && item() === j() }}
                              role="menuitem"
                              onMouseEnter={() => {
                                setArea("sub");
                                setItem(j());
                              }}
                              onClick={(e) => {
                                e.stopPropagation();
                                run(entry.command);
                              }}
                            >
                              <span class="app-menu__label">{props.titleFor(entry.command)}</span>
                              <span class="app-menu__shortcut">{props.shortcutFor(entry.command) ?? ""}</span>
                            </div>
                          )
                        }
                      </For>
                    </div>
                  </Show>
                </div>
              );
            }}
          </For>
        </div>
      </Show>
    </div>
  );
}
