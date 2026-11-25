import { For, Show } from "solid-js";
import type { PermissionRequest, RunState } from "./run";
import { MorphLoader } from "../ui/MorphLoader";
import "./agents.css";

const STATUS_TEXT: Record<RunState["status"], string> = {
  starting: "Starting…",
  working: "Working…",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};

const MAX_TOOLS = 4;

interface AgentCardProps {
  agent: string;
  state: RunState;
  changes: number;
  permission: PermissionRequest | null;
  onAnswer: (optionId: string | null) => void;
  onStop: () => void;
  onDismiss: () => void;
  onReview: () => void;
}

// What the agent is doing right now, in one glance. Not a transcript: the latest message,
// the last few tool calls, and the one question it might be waiting on.
export function AgentCard(props: AgentCardProps) {
  const busy = () => props.state.status === "starting" || props.state.status === "working";
  const tools = () => props.state.tools.slice(-MAX_TOOLS);
  const lastLines = () => props.state.message.trim().split("\n").slice(-4).join("\n");

  return (
    <aside class="agent-card" aria-label={`${props.agent} activity`} aria-live="polite">
      <header class="agent-card__header">
        <Show
          when={busy() && !props.permission}
          fallback={<span class={`agent-card__dot agent-card__dot--${props.permission ? "waiting" : props.state.status}`} aria-hidden="true" />}
        >
          <MorphLoader label={`${props.agent} is working`} />
        </Show>
        <span class="agent-card__name">{props.agent}</span>
        <span class="agent-card__status">{props.permission ? "Needs your OK" : STATUS_TEXT[props.state.status]}</span>
        <Show
          when={busy()}
          fallback={
            <button class="agent-card__icon" title="Dismiss" aria-label="Dismiss" onClick={() => props.onDismiss()}>
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
                <path d="M3 3l6 6M9 3l-6 6" />
              </svg>
            </button>
          }
        >
          <button class="agent-card__stop" onClick={() => props.onStop()}>
            Stop
          </button>
        </Show>
      </header>

      <Show when={props.state.plan.length > 0}>
        <ul class="agent-card__plan">
          <For each={props.state.plan}>
            {(entry) => (
              <li classList={{ "agent-card__plan-done": entry.status === "completed" }}>
                <span aria-hidden="true">{entry.status === "completed" ? "✓" : entry.status === "in_progress" ? "›" : "·"}</span>
                {entry.content}
              </li>
            )}
          </For>
        </ul>
      </Show>

      <Show when={tools().length > 0}>
        <ul class="agent-card__tools">
          <For each={tools()}>
            {(tool) => (
              <li class="agent-card__tool">
                <span class="agent-card__tool-title">{tool.title}</span>
                <span class={`agent-card__tool-status agent-card__tool-status--${tool.status}`}>{tool.status.replace("_", " ")}</span>
              </li>
            )}
          </For>
        </ul>
      </Show>

      <Show when={lastLines()}>
        <p class="agent-card__message">{lastLines()}</p>
      </Show>

      <Show when={props.state.error}>{(error) => <p class="agent-card__error">{error()}</p>}</Show>

      <Show when={props.permission}>
        {(request) => (
          <div class="agent-card__permission" role="alertdialog" aria-label="Permission request">
            <p class="agent-card__permission-title">{request().title}</p>
            <div class="agent-card__permission-options">
              <For each={request().options}>
                {(option) => (
                  <button
                    class="agent-card__option"
                    classList={{
                      "agent-card__option--allow": option.kind.startsWith("allow"),
                      "agent-card__option--reject": option.kind.startsWith("reject"),
                    }}
                    onClick={() => props.onAnswer(option.optionId)}
                  >
                    {option.name}
                  </button>
                )}
              </For>
            </div>
          </div>
        )}
      </Show>

      <Show when={props.changes > 0}>
        <button class="agent-card__review" onClick={() => props.onReview()}>
          Review {props.changes} change{props.changes === 1 ? "" : "s"}
        </button>
      </Show>
    </aside>
  );
}
