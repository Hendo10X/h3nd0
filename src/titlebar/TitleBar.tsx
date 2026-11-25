import { Show, type JSX } from "solid-js";
import { isMac, isTauri } from "../core/platform";
import { AppMenu } from "./AppMenu";
import type { Menu } from "./menu";
import { WindowControls } from "./WindowControls";
import "./titlebar.css";

interface TitleBarProps {
  menus: readonly Menu[];
  titleFor: (command: string) => string;
  shortcutFor: (command: string) => string | null;
  onRun: (command: string) => void;
  center?: JSX.Element;
  actions?: JSX.Element;
}

// data-tauri-drag-region only applies to the element that has it, not its children.
export function TitleBar(props: TitleBarProps) {
  const desktop = isTauri();
  return (
    <header class="titlebar" classList={{ "titlebar--mac": desktop && isMac }} data-tauri-drag-region>
      <AppMenu menus={props.menus} titleFor={props.titleFor} shortcutFor={props.shortcutFor} onRun={props.onRun} />
      {props.center}
      <div class="titlebar__drag" data-tauri-drag-region />
      <div class="titlebar__actions">{props.actions}</div>
      <Show when={desktop && !isMac}>
        <WindowControls />
      </Show>
    </header>
  );
}
