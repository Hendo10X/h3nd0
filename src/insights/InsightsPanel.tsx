import { For, Show, createMemo, onMount } from "solid-js";
import type { ProjectInsights } from "../core/insights";
import { basename } from "../core/platform";
import { FileIcon } from "../ui/icons";
import { compactNumber, languageShares, percent } from "./model";
import "./insights.css";

interface InsightsPanelProps {
  folder: string | null;
  insights: ProjectInsights | null;
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onClose: () => void;
  onOpenFile: (rel: string) => void;
}

export function InsightsPanel(props: InsightsPanelProps) {
  let panel!: HTMLElement;
  const shares = createMemo(() => languageShares(props.insights?.languages ?? []));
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
        <div class="insights__heading">
          <span class="insights__title">Insights</span>
          <span class="insights__folder">{props.folder ?? "No folder open"}</span>
        </div>
        <button class="insights__icon-button" title="Refresh" aria-label="Refresh" disabled={props.loading} onClick={() => props.onRefresh()}>
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" classList={{ "insights__spin": props.loading }} aria-hidden="true">
            <path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" />
          </svg>
        </button>
        <button class="insights__icon-button" title="Close (Escape)" aria-label="Close" onClick={() => props.onClose()}>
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
        <p class="insights__note">Counting lines…</p>
      </Show>

      <Show when={props.folder ? props.insights : null}>
        {(data) => (
          <>
            <div class="insights__stats">
              <Stat value={compactNumber(data().lines)} label="Lines" title={data().lines.toLocaleString()} />
              <Stat value={compactNumber(data().files)} label="Files" title={data().files.toLocaleString()} />
              <Stat value={String(languageCount())} label="Languages" />
            </div>

            <Show when={shares().length > 0}>
              <section class="insights__section" aria-label="Languages by lines of code">
                <div class="insights__bar" role="img" aria-label={shares().map((s) => `${s.name} ${percent(s.share)}`).join(", ")}>
                  <For each={shares()}>
                    {(share) => <span class="insights__segment" style={{ width: `${share.share * 100}%`, background: share.color }} title={`${share.name} ${percent(share.share)}`} />}
                  </For>
                </div>
                <ul class="insights__legend">
                  <For each={shares()}>
                    {(share) => (
                      <li class="insights__legend-row">
                        <span class="insights__dot" style={{ background: share.color }} />
                        <span class="insights__legend-name">{share.name}</span>
                        <span class="insights__legend-lines">{compactNumber(share.lines)}</span>
                        <span class="insights__legend-share">{percent(share.share)}</span>
                      </li>
                    )}
                  </For>
                </ul>
              </section>
            </Show>

            <Show when={data().largest.length > 0}>
              <section class="insights__section">
                <h3 class="insights__label">Largest files</h3>
                <For each={data().largest}>
                  {(file) => (
                    <button class="insights__file" title={file.rel} onClick={() => props.onOpenFile(file.rel)}>
                      <FileIcon path={file.rel} />
                      <span class="insights__file-name">{basename(file.rel)}</span>
                      <span class="insights__file-lines">{file.lines.toLocaleString()} lines</span>
                    </button>
                  )}
                </For>
              </section>
            </Show>

            <section class="insights__section">
              <h3 class="insights__label">Agents</h3>
              <p class="insights__empty">
                No agent runs yet. When agents start editing this folder, you'll see which ones did the work and how much of it
                you accepted.
              </p>
            </section>

            <footer class="insights__footer">
              Scanned {data().files.toLocaleString()} files in {data().elapsedMs.toLocaleString()} ms
              {data().truncated ? " (stopped at the limit)" : ""}
            </footer>
          </>
        )}
      </Show>
    </aside>
  );
}

function Stat(props: { value: string; label: string; title?: string }) {
  return (
    <div class="insights__stat" title={props.title}>
      <span class="insights__stat-value">{props.value}</span>
      <span class="insights__stat-label">{props.label}</span>
    </div>
  );
}
