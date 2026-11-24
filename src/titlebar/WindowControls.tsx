import { Show, createSignal, onCleanup, onMount } from "solid-js";
import { getCurrentWindow } from "@tauri-apps/api/window";

// Windows/Linux only: macOS keeps its native traffic lights.
export function WindowControls() {
  const win = getCurrentWindow();
  const [maximized, setMaximized] = createSignal(false);

  // onCleanup must be registered synchronously; after an await Solid no longer knows the owner.
  let unlisten: (() => void) | undefined;
  let disposed = false;
  onCleanup(() => {
    disposed = true;
    unlisten?.();
  });

  onMount(async () => {
    const sync = async () => setMaximized(await win.isMaximized());
    void sync();
    const stop = await win.onResized(() => void sync());
    if (disposed) stop();
    else unlisten = stop;
  });

  return (
    <div class="window-controls">
      <button class="window-controls__button" aria-label="Minimize" onClick={() => void win.minimize()}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0 5.5h10" stroke="currentColor" />
        </svg>
      </button>
      <button
        class="window-controls__button"
        aria-label={maximized() ? "Restore" : "Maximize"}
        onClick={() => void win.toggleMaximize()}
      >
        <Show
          when={maximized()}
          fallback={
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" />
            </svg>
          }
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M2.5 2.5V0.5h7v7h-2" fill="none" stroke="currentColor" />
            <rect x="0.5" y="2.5" width="7" height="7" fill="none" stroke="currentColor" />
          </svg>
        </Show>
      </button>
      <button class="window-controls__button window-controls__button--close" aria-label="Close" onClick={() => void win.close()}>
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" stroke="currentColor" />
        </svg>
      </button>
    </div>
  );
}
