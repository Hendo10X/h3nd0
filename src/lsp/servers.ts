import { lspSend, lspStart, lspStop, type ServerFamily } from "../core/lsp";
import { languageForPath } from "../editor/languages";
import { JsonRpcClient } from "../core/jsonrpc";
import { pathToUri, uriToPath } from "./uri";

export interface Position {
  line: number;
  character: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface LspDiagnostic {
  range: Range;
  severity?: 1 | 2 | 3 | 4;
  message: string;
  source?: string;
}

export interface LspCompletionItem {
  label: string;
  kind?: number;
  detail?: string;
  documentation?: string | { kind: string; value: string };
  sortText?: string;
  insertText?: string;
  textEdit?: { range?: Range; insert?: Range; newText: string };
}

export interface Location {
  path: string;
  range: Range;
}

type Status = (message: { tone: "info" | "error"; text: string }) => void;

export type ServerStatus =
  | { state: "starting" }
  | { state: "running"; name: string }
  | { state: "missing" }
  | { state: "untrusted"; name: string }
  | { state: "stopped" }
  | { state: "failed" };
type Untrusted = (serverName: string) => void;

interface Session {
  client: JsonRpcClient;
  id: number;
  name: string;
  open: Map<string, number>;
  // LSP 3.17 "pull" diagnostics: the client asks (TypeScript 7). Otherwise the server pushes (gopls).
  pull: boolean;
  resultIds: Map<string, string>;
  pullTickets: Map<string, number>;
}

const CHANGE_DEBOUNCE_MS = 150;

// Servers ask these during startup; sensible defaults keep them happy without configuration.
const LSP_DEFAULT_HANDLERS: Record<string, (params: unknown) => unknown> = {
  "workspace/configuration": (params) => ((params as { items?: unknown[] }).items ?? []).map(() => null),
  "window/workDoneProgress/create": () => null,
  "client/registerCapability": () => null,
  "client/unregisterCapability": () => null,
  "window/showMessageRequest": () => null,
  "workspace/workspaceFolders": () => null,
};

const INSTALL_HINTS: Record<ServerFamily, string> = {
  typescript: "TypeScript support needs TypeScript 7 in the project, or typescript-language-server",
  python: "Python support needs basedpyright: pip install basedpyright",
  go: "Go support needs gopls: go install golang.org/x/tools/gopls@latest",
};

export function familyFor(path: string): ServerFamily | null {
  const id = languageForPath(path).id;
  if (id === "typescript" || id === "javascript") return "typescript";
  if (id === "python" || id === "go") return id;
  return null;
}

function languageIdFor(path: string): string {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  const id = languageForPath(path).id;
  if (id === "typescript") return ext === "tsx" ? "typescriptreact" : "typescript";
  if (id === "javascript") return ext === "jsx" ? "javascriptreact" : "javascript";
  return id;
}

const CAPABILITIES = {
  general: { positionEncodings: ["utf-16"] },
  workspace: { configuration: true, workspaceFolders: true },
  textDocument: {
    synchronization: { didSave: false, dynamicRegistration: false },
    completion: {
      completionItem: { snippetSupport: false, documentationFormat: ["plaintext", "markdown"] },
      contextSupport: true,
    },
    hover: { contentFormat: ["plaintext", "markdown"] },
    diagnostic: { dynamicRegistration: false, relatedDocumentSupport: false },
    definition: { linkSupport: true },
    publishDiagnostics: { relatedInformation: false },
  },
};

// One server per language family for the open folder, started the first time a file needs it.
export class LanguageServers {
  private readonly sessions = new Map<ServerFamily, Promise<Session | null>>();
  private readonly diagnostics = new Map<string, LspDiagnostic[]>();
  private readonly diagnosticListeners = new Map<string, Set<(diagnostics: LspDiagnostic[]) => void>>();
  private readonly pendingText = new Map<string, { read: () => string; timer: ReturnType<typeof setTimeout> }>();
  // Latest text source per file, so files can be re-opened when a server starts later (e.g. after trusting).
  private readonly known = new Map<string, () => string>();
  private disposed = false;
  private readonly statuses = new Map<ServerFamily, ServerStatus>();
  private readonly statusListeners = new Set<() => void>();

  constructor(
    private readonly root: string,
    private readonly status: Status,
    private readonly untrusted: Untrusted,
  ) {}

  private inWorkspace(path: string): boolean {
    return path.toLowerCase().startsWith(this.root.toLowerCase());
  }

  statusOf(family: ServerFamily): ServerStatus | null {
    return this.statuses.get(family) ?? null;
  }

  onStatusChange(listener: () => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  private setStatus(family: ServerFamily, status: ServerStatus) {
    this.statuses.set(family, status);
    for (const listener of this.statusListeners) listener();
  }

  private session(family: ServerFamily): Promise<Session | null> {
    let session = this.sessions.get(family);
    if (!session) {
      session = this.start(family);
      this.sessions.set(family, session);
    }
    return session;
  }

  private async start(family: ServerFamily): Promise<Session | null> {
    let client: JsonRpcClient | undefined;
    let id = 0;
    this.setStatus(family, { state: "starting" });
    try {
      const started = await lspStart(
        family,
        (message) => client?.handle(message as Parameters<JsonRpcClient["handle"]>[0]),
        () => this.onExit(family, client),
      );
      if (started.status === "missing") {
        this.setStatus(family, { state: "missing" });
        this.status({ tone: "info", text: INSTALL_HINTS[family] });
        return null;
      }
      if (started.status === "untrusted") {
        this.setStatus(family, { state: "untrusted", name: started.name });
        this.sessions.delete(family);
        this.untrusted(started.name);
        return null;
      }
      id = started.id;
      client = new JsonRpcClient((message) => void lspSend(id, message));
      for (const [method, handler] of Object.entries(LSP_DEFAULT_HANDLERS)) client.onRequest(method, handler);
      const name = started.name;
      client.on("textDocument/publishDiagnostics", (params) => {
        const { uri, diagnostics } = params as { uri: string; diagnostics: LspDiagnostic[] };
        this.setDiagnostics(uriToPath(uri), diagnostics);
      });

      const rootUri = pathToUri(started.root);
      const result = await client.request<{ capabilities?: { diagnosticProvider?: unknown } }>("initialize", {
        processId: null,
        clientInfo: { name: "h3nd0" },
        rootUri,
        workspaceFolders: [{ uri: rootUri, name: started.root.split(/[\\/]/).pop() }],
        capabilities: CAPABILITIES,
      });
      client.notify("initialized", {});
      if (this.disposed) {
        void lspStop(id);
        return null;
      }
      const session: Session = {
        client,
        id,
        name: started.name,
        open: new Map(),
        pull: Boolean(result.capabilities?.diagnosticProvider),
        resultIds: new Map(),
        pullTickets: new Map(),
      };
      this.setStatus(family, { state: "running", name });
      client.onRequest("workspace/diagnostic/refresh", () => {
        for (const path of session.open.keys()) void this.pull(session, path);
        return null;
      });
      return session;
    } catch (err) {
      if (id) void lspStop(id);
      this.setStatus(family, { state: "failed" });
      this.status({ tone: "error", text: `${family} language server failed to start: ${err instanceof Error ? err.message : String(err)}` });
      return null;
    }
  }

  private onExit(family: ServerFamily, client: JsonRpcClient | undefined) {
    client?.close();
    this.sessions.delete(family);
    if (!this.disposed) this.setStatus(family, { state: "stopped" });
    for (const path of [...this.diagnostics.keys()]) {
      if (familyFor(path) === family) this.setDiagnostics(path, []);
    }
    if (!this.disposed) this.status({ tone: "error", text: `The ${family} language server stopped` });
  }

  private setDiagnostics(path: string, diagnostics: LspDiagnostic[]) {
    if (diagnostics.length === 0) this.diagnostics.delete(path);
    else this.diagnostics.set(path, diagnostics);
    for (const listener of this.diagnosticListeners.get(path) ?? []) listener(diagnostics);
  }

  diagnosticsFor(path: string): LspDiagnostic[] {
    return this.diagnostics.get(path) ?? [];
  }

  onDiagnostics(path: string, listener: (diagnostics: LspDiagnostic[]) => void): () => void {
    let set = this.diagnosticListeners.get(path);
    if (!set) this.diagnosticListeners.set(path, (set = new Set()));
    set.add(listener);
    return () => set.delete(listener);
  }

  private async pull(session: Session, path: string): Promise<void> {
    if (!session.pull) return;
    const ticket = (session.pullTickets.get(path) ?? 0) + 1;
    session.pullTickets.set(path, ticket);
    type Report = { kind: "full"; resultId?: string; items: LspDiagnostic[] } | { kind: "unchanged"; resultId?: string };
    try {
      const previousResultId = session.resultIds.get(path);
      const report = await session.client.request<Report>("textDocument/diagnostic", {
        textDocument: { uri: pathToUri(path) },
        ...(previousResultId ? { previousResultId } : {}),
      });
      // An older pull answering late must not overwrite a newer one (the ticket pattern again).
      if (session.pullTickets.get(path) !== ticket || !session.open.has(path)) return;
      if (report.resultId) session.resultIds.set(path, report.resultId);
      if (report.kind === "full") this.setDiagnostics(path, report.items);
    } catch {
      return;
    }
  }

  private async ready(path: string): Promise<Session | null> {
    const family = familyFor(path);
    if (!family || !this.inWorkspace(path) || this.disposed) return null;
    return this.session(family);
  }

  async open(path: string, text: string): Promise<void> {
    if (!this.known.has(path)) this.known.set(path, () => text);
    const session = await this.ready(path);
    if (!session || session.open.has(path)) return;
    session.open.set(path, 1);
    session.client.notify("textDocument/didOpen", {
      textDocument: { uri: pathToUri(path), languageId: languageIdFor(path), version: 1, text },
    });
    void this.pull(session, path);
  }

  // Debounced: typing sends at most one full-text update per pause, not one per keystroke.
  update(path: string, read: () => string): void {
    this.known.set(path, read);
    const previous = this.pendingText.get(path);
    if (previous) clearTimeout(previous.timer);
    const timer = setTimeout(() => void this.flush(path), CHANGE_DEBOUNCE_MS);
    this.pendingText.set(path, { read, timer });
  }

  // Requests call this first, so the server never answers about text it hasn't seen.
  async flush(path: string): Promise<void> {
    const pending = this.pendingText.get(path);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pendingText.delete(path);
    const text = pending.read();
    const session = await this.ready(path);
    if (!session) return;
    if (!session.open.has(path)) return this.open(path, text);
    const version = (session.open.get(path) ?? 1) + 1;
    session.open.set(path, version);
    session.client.notify("textDocument/didChange", {
      textDocument: { uri: pathToUri(path), version },
      contentChanges: [{ text }],
    });
    void this.pull(session, path);
  }

  async close(path: string): Promise<void> {
    const pending = this.pendingText.get(path);
    if (pending) clearTimeout(pending.timer);
    this.pendingText.delete(path);
    this.known.delete(path);
    const session = await this.ready(path);
    if (!session?.open.has(path)) return;
    session.open.delete(path);
    session.resultIds.delete(path);
    session.client.notify("textDocument/didClose", { textDocument: { uri: pathToUri(path) } });
    this.setDiagnostics(path, []);
  }

  private async query<T>(path: string, method: string, position: Position): Promise<T | null> {
    await this.flush(path);
    const session = await this.ready(path);
    if (!session?.open.has(path)) return null;
    try {
      return await session.client.request<T>(method, { textDocument: { uri: pathToUri(path) }, position });
    } catch {
      return null;
    }
  }

  async completion(path: string, position: Position): Promise<LspCompletionItem[]> {
    const result = await this.query<LspCompletionItem[] | { items: LspCompletionItem[] }>(path, "textDocument/completion", position);
    if (!result) return [];
    return Array.isArray(result) ? result : result.items;
  }

  async hover(path: string, position: Position): Promise<string | null> {
    type Marked = string | { language?: string; value: string; kind?: string };
    const result = await this.query<{ contents: Marked | Marked[] }>(path, "textDocument/hover", position);
    if (!result) return null;
    const parts = Array.isArray(result.contents) ? result.contents : [result.contents];
    const text = parts
      .map((part) => (typeof part === "string" ? part : part.language ? `\`\`\`${part.language}\n${part.value}\n\`\`\`` : part.value))
      .join("\n\n")
      .trim();
    return text || null;
  }

  async definition(path: string, position: Position): Promise<Location | null> {
    type Loc = { uri: string; range: Range } | { targetUri: string; targetSelectionRange: Range };
    const result = await this.query<Loc | Loc[]>(path, "textDocument/definition", position);
    const first = Array.isArray(result) ? result[0] : result;
    if (!first) return null;
    return "targetUri" in first
      ? { path: uriToPath(first.targetUri), range: first.targetSelectionRange }
      : { path: uriToPath(first.uri), range: first.range };
  }

  // After the folder is trusted: start servers again and re-open every file we know about.
  retry(): void {
    for (const [path, read] of this.known) void this.open(path, read());
  }

  dispose(): void {
    this.disposed = true;
    for (const pending of this.pendingText.values()) clearTimeout(pending.timer);
    for (const session of this.sessions.values()) {
      void session.then((s) => {
        if (!s) return;
        s.client.close();
        void lspStop(s.id);
      });
    }
    this.sessions.clear();
  }
}
