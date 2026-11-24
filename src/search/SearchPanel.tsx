import { For, Show, createEffect, createSignal, on, onCleanup } from "solid-js";
import { isFsError } from "../core/fs";
import { basename } from "../core/platform";
import { cancelSearch, searchProject, type FileMatches, type LineMatch, type SearchQuery, type SearchSummary } from "../core/search";
import type { RevealTarget } from "../editor/Editor";
import { FileIcon } from "../ui/icons";
import { highlight } from "./highlight";
import "./search.css";

const DEBOUNCE_MS = 200;

interface SearchPanelProps {
  focusRequest: number;
  onReveal: (target: RevealTarget) => void;
}

export function SearchPanel(props: SearchPanelProps) {
  let input!: HTMLInputElement;
  const [pattern, setPattern] = createSignal("");
  const [caseSensitive, setCaseSensitive] = createSignal(false);
  const [wholeWord, setWholeWord] = createSignal(false);
  const [regex, setRegex] = createSignal(false);

  const [results, setResults] = createSignal<FileMatches[]>([]);
  const [summary, setSummary] = createSignal<SearchSummary | null>(null);
  const [searching, setSearching] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [collapsed, setCollapsed] = createSignal<ReadonlySet<string>>(new Set());

  let ticket = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  async function run() {
    clearTimeout(timer);
    const mine = ++ticket;
    const query: SearchQuery = { pattern: pattern(), regex: regex(), caseSensitive: caseSensitive(), wholeWord: wholeWord() };

    if (query.pattern === "") {
      void cancelSearch();
      setResults([]);
      setSummary(null);
      setError(null);
      setSearching(false);
      return;
    }

    setSearching(true);
    setError(null);
    // Old results stay on screen until the first new batch replaces them, so typing doesn't flicker.
    let fresh = true;
    let buffer: FileMatches[] = [];
    let frame = 0;
    const flush = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (mine !== ticket) return;
      const batch = buffer;
      buffer = [];
      if (fresh) {
        fresh = false;
        setCollapsed(new Set<string>());
        setResults(batch);
      } else if (batch.length > 0) {
        setResults((prev) => [...prev, ...batch]);
      }
    };

    try {
      await searchProject(query, (event) => {
        if (mine !== ticket) return;
        if (event.kind === "file") {
          buffer.push(event);
          if (frame === 0) frame = requestAnimationFrame(flush);
        } else {
          flush();
          setSummary(event);
          setSearching(false);
        }
      });
    } catch (err) {
      if (mine !== ticket) return;
      cancelAnimationFrame(frame);
      setResults([]);
      setSummary(null);
      setSearching(false);
      setError(isFsError(err) ? err.message : String(err));
    }
  }

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void run(), DEBOUNCE_MS);
  };

  createEffect(on([caseSensitive, wholeWord, regex], () => void run(), { defer: true }));
  createEffect(
    on(
      () => props.focusRequest,
      () => {
        input.focus();
        input.select();
      },
      { defer: true },
    ),
  );

  onCleanup(() => {
    clearTimeout(timer);
    ticket++;
    void cancelSearch();
  });

  const toggleFile = (rel: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(rel)) next.delete(rel);
      else next.add(rel);
      return next;
    });

  const status = () => {
    if (error()) return null;
    const s = summary();
    if (searching()) return "Searching…";
    if (!s) return null;
    if (s.matches === 0) return "No results";
    const text = `${s.matches.toLocaleString()} result${s.matches === 1 ? "" : "s"} in ${s.files.toLocaleString()} file${s.files === 1 ? "" : "s"}`;
    return s.truncated ? `${text} (stopped at the limit; refine the search)` : text;
  };

  return (
    <div class="search">
      <div class="search__field">
        <input
          ref={input}
          class="search__input"
          placeholder="Search"
          spellcheck={false}
          value={pattern()}
          onInput={(e) => {
            setPattern(e.currentTarget.value);
            schedule();
          }}
          onKeyDown={(e) => e.key === "Enter" && void run()}
        />
        <Toggle label="Match Case" text="Aa" pressed={caseSensitive()} onToggle={() => setCaseSensitive((v) => !v)} />
        <Toggle label="Match Whole Word" text="ab" underline pressed={wholeWord()} onToggle={() => setWholeWord((v) => !v)} />
        <Toggle label="Use Regular Expression" text=".*" pressed={regex()} onToggle={() => setRegex((v) => !v)} />
      </div>
      <Show when={error()}>{(message) => <p class="search__error">{message()}</p>}</Show>
      <Show when={status()}>{(text) => <p class="search__status">{text()}</p>}</Show>
      <div class="search__results">
        <For each={results()}>
          {(file) => {
            const open = () => !collapsed().has(file.rel);
            const name = basename(file.rel);
            const dir = file.rel.slice(0, Math.max(0, file.rel.length - name.length - 1));
            const count = file.lines.reduce((n, l) => n + l.ranges.length, 0);
            return (
              <div class="search-file">
                <div class="tree-row search-file__header" title={file.rel} onClick={() => toggleFile(file.rel)}>
                  <svg class="tree-row__chevron" classList={{ "tree-row__chevron--open": open() }} width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" stroke-width="1.3" />
                  </svg>
                  <FileIcon path={name} />
                  <span class="search-file__name">{name}</span>
                  <span class="search-file__dir">{dir}</span>
                  <span class="search-file__count">{count}</span>
                </div>
                <Show when={open()}>
                  <For each={file.lines}>
                    {(match) => <MatchRow match={match} onClick={() => props.onReveal({ path: file.path, line: match.line, column: match.column, endColumn: match.endColumn })} />}
                  </For>
                </Show>
              </div>
            );
          }}
        </For>
      </div>
    </div>
  );
}

function MatchRow(props: { match: LineMatch; onClick: () => void }) {
  return (
    <div class="tree-row search-line" title={`Line ${props.match.line}`} onClick={() => props.onClick()}>
      <span class="search-line__text">
        {props.match.previewCut ? "…" : ""}
        {highlight(props.match.preview, props.match.ranges)}
      </span>
    </div>
  );
}

function Toggle(props: { label: string; text: string; pressed: boolean; underline?: boolean; onToggle: () => void }) {
  return (
    <button
      class="search__toggle"
      classList={{ "search__toggle--on": props.pressed, "search__toggle--underline": props.underline === true }}
      title={props.label}
      aria-label={props.label}
      aria-pressed={props.pressed}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => props.onToggle()}
    >
      {props.text}
    </button>
  );
}
