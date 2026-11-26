import { For } from "solid-js";
import "./keys.css";

// "Ctrl+K Ctrl+O" renders as two keycaps, one per chord.
export function Keys(props: { combo: string; class?: string }) {
  return (
    <span class={`keys ${props.class ?? ""}`}>
      <For each={props.combo.split(" ").filter(Boolean)}>{(chord) => <kbd class="keys__cap">{chord}</kbd>}</For>
    </span>
  );
}
