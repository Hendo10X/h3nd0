import { For, Show, createMemo, onMount } from "solid-js";
import type { ProjectInsights } from "../core/insights";
import { compactNumber, languageShares, percent } from "./model";
import "./insights.css";

const TOP_LANGUAGES = 4;

interface InsightsPanelProps {
  folder: string | null;
  insights: ProjectInsights | null;
  loading: boolean;
  error: string | null;
  agents: Record<string, { runs: number; proposed: number; accepted: number; rejected: number }>;
  onClose: () => void;
}

// Only the important bits: how big the folder is, what it's written in, and (soon) who wrote it.
export function InsightsPanel(props: InsightsPanelProps) {
  let panel!: HTMLElement;
  const shares = createMemo(() => languageShares(props.insights?.languages ?? [], TOP_LANGUAGES));
  const languageCount = () => props.insights?.languages.filter((l) => l.name !== "Other").length ?? 0;
  onMount(() => panel.focus());

  return (
    <aside
      ref={panel}
      class="insights"
      tabIndex={-1}
      aria-label="Project insights"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          props.onClose();
        }
      }}
    >
      <header class="insights__header">
        <span class="insights__title">Insights</span>
        <span class="insights__folder">{props.folder ?? ""}</span>
        <button class="insights__close" title="Close (Escape)" aria-label="Close" onClick={() => props.onClose()}>
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true">
            <path d="M3 3l6 6M9 3l-6 6" />
          </svg>
        </button>
      </header>

      <Show when={!props.folder}>
        <p class="insights__note">Open a folder to see what it's made of.</p>
      </Show>
      <Show when={props.error}>{(message) => <p class="insights__note insights__note--error">{message()}</p>}</Show>
      <Show when={props.folder && !props.insights && props.loading}>
        <p class="insights__note">Counting…</p>
      </Show>

      <Show when={props.folder ? props.insights : null}>
        {(data) => (
          <>
            <div class="insights__hero" title={`${data().lines.toLocaleString()} lines`}>
              <span class="insights__hero-value">{compactNumber(data().lines)}</span>
              <span class="insights__hero-label">
                lines · {compactNumber(data().files)} files · {languageCount()} language{languageCount() === 1 ? "" : "s"}
              </span>
            </div>

            <Show when={shares().length > 0}>
              <div class="insights__bar" role="img" aria-label={shares().map((s) => `${s.name} ${percent(s.share)}`).join(", ")}>
                <For each={shares()}>
                  {(share) => <span class="insights__segment" style={{ width: `${share.share * 100}%`, background: share.color }} />}
                </For>
              </div>
              <ul class="insights__legend">
                <For each={shares()}>
                  {(share) => (
                    <li class="insights__legend-row">
                      <span class="insights__dot" style={{ background: share.color }} />
                      <span class="insights__legend-name">{share.name}</span>
                      <span class="insights__legend-share">{percent(share.share)}</span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>

            <div class="insights__agents">
              <span class="insights__label">Agents</span>
              <Show when={Object.keys(props.agents).length > 0} fallback={<span>No agent runs yet</span>}>
                <For each={Object.entries(props.agents).sort((a, b) => b[1].runs - a[1].runs)}>
                  {([name, s]) => (
                    <div class="insights__agent-row" title={`${s.proposed} files changed, ${s.accepted} accepted, ${s.rejected} rejected`}>
                      <span class="insights__agent-name">{name}</span>
                      <span>
                        {s.runs} run{s.runs === 1 ? "" : "s"} · {s.accepted}/{s.proposed} accepted
                      </span>
                    </div>
                  )}
                </For>
              </Show>
            </div>
          </>
        )}
      </Show>
    </aside>
  );
}
