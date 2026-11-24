import { Show, Suspense, createEffect, createSignal, lazy } from "solid-js";
import { isTauri } from "../core/platform";
import "./terminal.css";

// xterm is ~300 KB; it loads the first time the terminal opens, not at startup.
const TerminalView = lazy(() => import("./TerminalView"));

const MIN_HEIGHT = 80;
const MAX_FRACTION = 0.8;

interface TerminalDockProps {
  open: boolean;
  focusRequest: number;
  onHide: () => void;
  onError: (message: string) => void;
}

export function TerminalDock(props: TerminalDockProps) {
  let dock!: HTMLDivElement;
  const [height, setHeight] = createSignal(240);
  const [everOpened, setEverOpened] = createSignal(false);
  // Mounted on first open, then kept (hidden) so the shell survives being toggled away.
  createEffect(() => {
    if (props.open) setEverOpened(true);
  });

  const onPointerDown = (event: PointerEvent) => {
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    const container = dock.parentElement;
    const bottom = dock.getBoundingClientRect().bottom;
    const move = (e: PointerEvent) => {
      const max = (container?.clientHeight ?? window.innerHeight) * MAX_FRACTION;
      setHeight(Math.round(Math.min(max, Math.max(MIN_HEIGHT, bottom - e.clientY))));
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
  };

  return (
    <Show when={everOpened()}>
      <div ref={dock} class="terminal-dock" hidden={!props.open} style={{ height: `${height()}px` }}>
        <div class="terminal-dock__resize" role="separator" aria-orientation="horizontal" onPointerDown={onPointerDown} />
        <header class="terminal-dock__header">
          <span class="terminal-dock__title">Terminal</span>
          <button class="terminal-dock__close" aria-label="Hide terminal" title="Hide terminal" onClick={() => props.onHide()}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
              <path d="M18 6l-12 12M6 6l12 12" />
            </svg>
          </button>
        </header>
        <Show when={isTauri()} fallback={<p class="terminal-dock__note">The terminal needs the desktop app: pnpm tauri dev</p>}>
          <Suspense fallback={<p class="terminal-dock__note">Starting terminal…</p>}>
            <TerminalView visible={props.open} focusRequest={props.focusRequest} onError={props.onError} />
          </Suspense>
        </Show>
      </div>
    </Show>
  );
}
