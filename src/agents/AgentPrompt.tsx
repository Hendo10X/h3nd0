import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import type { AgentKind } from "../core/agents";
import type { AvailableAgent } from "../core/settings";
import "./agents.css";

interface AgentPromptProps {
  agents: readonly AvailableAgent[];
  kind: AgentKind;
  onKind: (kind: AgentKind) => void;
  onSend: (text: string) => void;
  onClose: () => void;
}

// A task box, not a chat: you describe the job once; the agent's edits come back for review.
export function AgentPrompt(props: AgentPromptProps) {
  let input!: HTMLTextAreaElement;
  const [text, setText] = createSignal("");
  const restoreFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  onMount(() => input.focus());
  onCleanup(() => restoreFocus?.isConnected && restoreFocus.focus());

  const send = () => {
    const task = text().trim();
    if (!task) return;
    props.onClose();
    props.onSend(task);
  };

  return (
    <div class="agent-prompt-backdrop" onMouseDown={() => props.onClose()}>
      <div class="agent-prompt" role="dialog" aria-label="Ask an agent" onMouseDown={(e) => e.stopPropagation()}>
        <Show
          when={props.agents.length > 1}
          fallback={<span class="agent-prompt__single">{props.agents[0]?.name ?? "No agent installed"}</span>}
        >
          <div class="agent-prompt__agents" role="radiogroup" aria-label="Agent">
            <For each={props.agents}>
              {(agent) => (
                <button
                  class="agent-prompt__agent"
                  classList={{ "agent-prompt__agent--on": props.kind === agent.kind }}
                  role="radio"
                  aria-checked={props.kind === agent.kind}
                  onClick={() => props.onKind(agent.kind)}
                >
                  {agent.name}
                </button>
              )}
            </For>
          </div>
        </Show>
        <textarea
          ref={input}
          class="agent-prompt__input"
          rows={3}
          placeholder="Describe a task. Every edit comes back to you for review."
          spellcheck={false}
          value={text()}
          onInput={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            } else if (e.key === "Escape") {
              e.preventDefault();
              props.onClose();
            }
          }}
        />
        <p class="agent-prompt__hint">Enter to send · Shift+Enter for a new line · Esc to cancel</p>
      </div>
    </div>
  );
}
