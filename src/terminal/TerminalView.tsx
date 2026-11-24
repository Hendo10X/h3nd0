import { createEffect, on, onCleanup, onMount } from "solid-js";
import { Terminal, type ITheme } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { isFsError } from "../core/fs";
import { killTerminal, resizeTerminal, spawnTerminal, writeTerminal } from "../core/terminal";

const FONT = '"Geist Mono", ui-monospace, monospace';

const THEME: ITheme = {
  background: "#0a0a0a",
  foreground: "#e5e5e5",
  cursor: "#3080ff",
  cursorAccent: "#0a0a0a",
  selectionBackground: "#3080ff4d",
  black: "#262626",
  red: "#ff6568",
  green: "#10b981",
  yellow: "#f59e0b",
  blue: "#3080ff",
  magenta: "#a78bfa",
  cyan: "#06b6d4",
  white: "#d4d4d4",
  brightBlack: "#737373",
  brightRed: "#ff8a8c",
  brightGreen: "#34d399",
  brightYellow: "#fbbf24",
  brightBlue: "#60a5fa",
  brightMagenta: "#c4b5fd",
  brightCyan: "#22d3ee",
  brightWhite: "#fafafa",
};

interface TerminalViewProps {
  visible: boolean;
  focusRequest: number;
  onError: (message: string) => void;
}

export default function TerminalView(props: TerminalViewProps) {
  let host!: HTMLDivElement;
  let term: Terminal | undefined;
  let fit: FitAddon | undefined;
  let id: number | null = null;
  let exited = false;
  let disposed = false;
  let frame = 0;

  const refit = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (props.visible && host.clientWidth > 0) fit?.fit();
    });
  };

  async function start() {
    if (!term) return;
    exited = false;
    try {
      const t = term;
      const spawned = await spawnTerminal(
        t.cols,
        t.rows,
        (bytes) => t.write(bytes),
        (code) => {
          exited = true;
          id = null;
          const suffix = code === null ? "" : ` with code ${code}`;
          t.write(`\r\n\x1b[2m[process exited${suffix}. Press Enter to restart]\x1b[0m\r\n`);
        },
      );
      if (disposed) void killTerminal(spawned);
      else id = spawned;
    } catch (err) {
      props.onError(isFsError(err) ? err.message : String(err));
    }
  }

  // Cleanup is registered before any await, so it always belongs to this component.
  const observer = new ResizeObserver(refit);
  onCleanup(() => {
    disposed = true;
    observer.disconnect();
    cancelAnimationFrame(frame);
    if (id !== null) void killTerminal(id);
    term?.dispose();
  });

  onMount(async () => {
    // xterm measures one character to size its grid; measuring a fallback font gives the wrong grid.
    await document.fonts.load(`13px ${FONT}`);
    if (disposed) return;

    const t = new Terminal({
      fontFamily: FONT,
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      scrollback: 5000,
      theme: THEME,
    });
    term = t;
    fit = new FitAddon();
    t.loadAddon(fit);
    t.open(host);
    fit.fit();
    observer.observe(host);

    t.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown") return true;
      const copy = event.ctrlKey && event.key.toLowerCase() === "c" && (event.shiftKey || t.hasSelection());
      if (copy && t.hasSelection()) {
        void navigator.clipboard.writeText(t.getSelection());
        t.clearSelection();
        return false;
      }
      return true;
    });

    t.onData((data) => {
      if (exited) {
        if (data === "\r") {
          t.reset();
          void start();
        }
        return;
      }
      if (id !== null) void writeTerminal(id, data);
    });
    t.onResize(({ cols, rows }) => {
      if (id !== null) void resizeTerminal(id, cols, rows);
    });

    await start();
    if (props.visible) t.focus();
  });

  createEffect(
    on(
      () => props.visible,
      (visible) => {
        if (visible) refit();
      },
      { defer: true },
    ),
  );

  createEffect(
    on(
      () => props.focusRequest,
      () => {
        refit();
        term?.focus();
      },
      { defer: true },
    ),
  );

  return <div ref={host} class="terminal" />;
}
