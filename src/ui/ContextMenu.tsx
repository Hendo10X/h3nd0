import { For, Show, createSignal, onCleanup, onMount, type JSX } from "solid-js";
import "./contextMenu.css";

export type MenuItem = { label: string; icon?: () => JSX.Element; hint?: string; danger?: boolean; run: () => void } | "separator";

interface ContextMenuProps {
  x: number;
  y: number;
  items: readonly MenuItem[];
  onClose: () => void;
}

export function ContextMenu(props: ContextMenuProps) {
  let menu!: HTMLDivElement;
  const actions = () => props.items.filter((i): i is Exclude<MenuItem, "separator"> => i !== "separator");
  const [active, setActive] = createSignal(0);

  const close = () => props.onClose();
  const onOutside = (e: MouseEvent) => {
    if (!menu.contains(e.target as Node)) close();
  };

  onMount(() => {
    // Keep the menu on screen near the window's right and bottom edges.
    const rect = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(props.x, window.innerWidth - rect.width - 8)}px`;
    menu.style.top = `${Math.min(props.y, window.innerHeight - rect.height - 8)}px`;
    menu.focus();
    document.addEventListener("mousedown", onOutside, true);
  });
  onCleanup(() => document.removeEventListener("mousedown", onOutside, true));

  const run = (item: Exclude<MenuItem, "separator">) => {
    close();
    item.run();
  };

  return (
    <div
      ref={menu}
      class="context-menu"
      role="menu"
      tabIndex={-1}
      style={{ left: `${props.x}px`, top: `${props.y}px` }}
      onKeyDown={(e) => {
        const count = actions().length;
        if (e.key === "ArrowDown") setActive((i) => (i + 1) % count);
        else if (e.key === "ArrowUp") setActive((i) => (i - 1 + count) % count);
        else if (e.key === "Enter") {
          const item = actions()[active()];
          if (item) run(item);
        } else if (e.key === "Escape") close();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <For each={props.items}>
        {(item) =>
          item === "separator" ? (
            <div class="context-menu__separator" role="separator" />
          ) : (
            <div
              class="context-menu__item"
              classList={{
                "context-menu__item--active": actions()[active()] === item,
                "context-menu__item--danger": item.danger === true,
              }}
              role="menuitem"
              onMouseEnter={() => setActive(actions().indexOf(item))}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => run(item)}
            >
              <span class="context-menu__icon">
                <Show when={item.icon}>{(icon) => icon()()}</Show>
              </span>
              <span class="context-menu__label">{item.label}</span>
              <span class="context-menu__hint">{item.hint ?? ""}</span>
            </div>
          )
        }
      </For>
    </div>
  );
}
