import type { Panel, EditorView, ViewUpdate } from "@codemirror/view";
import {
  SearchQuery,
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  setSearchQuery,
} from "@codemirror/search";
import "./find.css";

const MAX_COUNT = 9999;

interface FindPanelApi {
  showReplace(): void;
}

const panels = new WeakMap<EditorView, FindPanelApi>();
let replaceOnOpen = false;

export function openFind(view: EditorView, withReplace: boolean): void {
  replaceOnOpen = withReplace;
  openSearchPanel(view);
  if (withReplace) panels.get(view)?.showReplace();
  replaceOnOpen = false;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, attrs: Record<string, string> = {}) {
  const node = document.createElement(tag);
  node.className = className;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

// "3 of 12": which match the cursor is on, counted up to a cap so huge files stay fast.
export function matchPosition(query: SearchQuery, view: EditorView): { index: number; total: number } {
  if (!query.valid) return { index: 0, total: 0 };
  const cursor = query.getCursor(view.state.doc) as Iterator<{ from: number; to: number }>;
  const selection = view.state.selection.main;
  let total = 0;
  let index = 0;
  for (let next = cursor.next(); !next.done && total < MAX_COUNT; next = cursor.next()) {
    total++;
    if (next.value.from === selection.from && next.value.to === selection.to) index = total;
  }
  return { index, total };
}

export function createFindPanel(view: EditorView): Panel {
  const dom = el("div", "cm-find");
  const toggleReplace = el("button", "cm-find__expand", { "aria-label": "Toggle replace", title: "Toggle replace" });
  toggleReplace.innerHTML = '<svg width="10" height="10" viewBox="0 0 10 10"><path d="M3.5 2 6.5 5 3.5 8" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>';

  const rows = el("div", "cm-find__rows");
  const findRow = el("div", "cm-find__row");
  const field = el("div", "cm-find__field");
  const search = el("input", "cm-find__input", { placeholder: "Find", "aria-label": "Find", spellcheck: "false", "main-field": "true" });
  const option = (text: string, label: string) => {
    const button = el("button", "cm-find__toggle", { "aria-label": label, title: label, "aria-pressed": "false" });
    button.textContent = text;
    return button;
  };
  const caseToggle = option("Aa", "Match Case");
  const wordToggle = option("ab", "Match Whole Word");
  wordToggle.classList.add("cm-find__toggle--underline");
  const regexToggle = option(".*", "Use Regular Expression");
  field.append(search, caseToggle, wordToggle, regexToggle);

  const count = el("span", "cm-find__count");
  const action = (label: string, svg: string) => {
    const button = el("button", "cm-find__action", { "aria-label": label, title: label });
    button.innerHTML = svg;
    return button;
  };
  const previous = action("Previous match (Shift+Enter)", '<svg width="12" height="12" viewBox="0 0 12 12"><path d="M6 9.5v-7M3 5.5l3-3 3 3" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>');
  const next = action("Next match (Enter)", '<svg width="12" height="12" viewBox="0 0 12 12"><path d="M6 2.5v7M3 6.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>');
  const close = action("Close (Escape)", '<svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" stroke-width="1.3"/></svg>');
  findRow.append(field, count, previous, next, close);

  const replaceRow = el("div", "cm-find__row cm-find__row--replace");
  const replaceField = el("div", "cm-find__field");
  const replace = el("input", "cm-find__input", { placeholder: "Replace", "aria-label": "Replace", spellcheck: "false" });
  replaceField.append(replace);
  const replaceOne = el("button", "cm-find__text-button", { title: "Replace (Enter)" });
  replaceOne.textContent = "Replace";
  const replaceEvery = el("button", "cm-find__text-button", { title: "Replace All (Ctrl+Alt+Enter)" });
  replaceEvery.textContent = "All";
  replaceRow.append(replaceField, replaceOne, replaceEvery);
  rows.append(findRow, replaceRow);
  dom.append(toggleReplace, rows);

  let replaceVisible = false;
  const setReplaceVisible = (visible: boolean) => {
    replaceVisible = visible;
    dom.classList.toggle("cm-find--replace", visible);
  };

  const pressed = (button: HTMLElement) => button.getAttribute("aria-pressed") === "true";
  const commit = () => {
    const query = new SearchQuery({
      search: search.value,
      caseSensitive: pressed(caseToggle),
      wholeWord: pressed(wordToggle),
      regexp: pressed(regexToggle),
      replace: replace.value,
    });
    if (!query.eq(getSearchQuery(view.state))) view.dispatch({ effects: setSearchQuery.of(query) });
  };

  const refreshCount = () => {
    const query = getSearchQuery(view.state);
    if (!query.search) {
      count.textContent = "";
      dom.classList.remove("cm-find--empty");
      return;
    }
    if (!query.valid) {
      count.textContent = "Invalid";
      dom.classList.add("cm-find--empty");
      return;
    }
    const { index, total } = matchPosition(query, view);
    const capped = total >= MAX_COUNT ? `${MAX_COUNT}+` : String(total);
    count.textContent = total === 0 ? "No results" : index > 0 ? `${index} of ${capped}` : `${capped} found`;
    dom.classList.toggle("cm-find--empty", total === 0);
  };

  const syncFromState = () => {
    const query = getSearchQuery(view.state);
    if (search.value !== query.search) search.value = query.search;
    if (replace.value !== query.replace) replace.value = query.replace;
    caseToggle.setAttribute("aria-pressed", String(query.caseSensitive));
    wordToggle.setAttribute("aria-pressed", String(query.wholeWord));
    regexToggle.setAttribute("aria-pressed", String(query.regexp));
  };

  for (const button of [caseToggle, wordToggle, regexToggle]) {
    button.addEventListener("mousedown", (e) => e.preventDefault());
    button.addEventListener("click", () => {
      button.setAttribute("aria-pressed", String(!pressed(button)));
      commit();
    });
  }
  search.addEventListener("input", commit);
  replace.addEventListener("input", commit);
  toggleReplace.addEventListener("click", () => setReplaceVisible(!replaceVisible));
  next.addEventListener("click", () => findNext(view));
  previous.addEventListener("click", () => findPrevious(view));
  replaceOne.addEventListener("click", () => replaceNext(view));
  replaceEvery.addEventListener("click", () => replaceAll(view));
  close.addEventListener("click", () => {
    closeSearchPanel(view);
    view.focus();
  });

  dom.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      closeSearchPanel(view);
      view.focus();
    } else if (event.key === "Enter" && event.target === search) {
      event.preventDefault();
      if (event.shiftKey) findPrevious(view);
      else findNext(view);
    } else if (event.key === "Enter" && event.target === replace) {
      event.preventDefault();
      if (event.ctrlKey && event.altKey) replaceAll(view);
      else replaceNext(view);
    }
  });

  const api: FindPanelApi = {
    showReplace() {
      setReplaceVisible(true);
      replace.focus();
      replace.select();
    },
  };
  panels.set(view, api);

  syncFromState();
  return {
    dom,
    top: true,
    mount() {
      if (replaceOnOpen) api.showReplace();
      else {
        search.focus();
        search.select();
      }
      refreshCount();
    },
    update(update: ViewUpdate) {
      if (update.transactions.some((tr) => tr.effects.some((e) => e.is(setSearchQuery)))) syncFromState();
      if (update.docChanged || update.selectionSet || update.transactions.some((tr) => tr.effects.length > 0)) refreshCount();
    },
    destroy() {
      panels.delete(view);
    },
  };
}
