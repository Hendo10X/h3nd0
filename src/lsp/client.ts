// A minimal JSON-RPC 2.0 client: matches responses to requests and answers the requests
// a server sends us. Transport-agnostic, so tests can drive it with plain objects.

type Id = number | string;

interface Message {
  jsonrpc: "2.0";
  id?: Id | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code: number; message: string };
}

export class ResponseError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

const METHOD_NOT_FOUND = -32601;

type ServerRequestHandler = (params: unknown) => unknown;

// Servers ask these during startup; sensible defaults keep them happy without configuration.
const DEFAULT_HANDLERS: Record<string, ServerRequestHandler> = {
  "workspace/configuration": (params) => ((params as { items?: unknown[] }).items ?? []).map(() => null),
  "window/workDoneProgress/create": () => null,
  "client/registerCapability": () => null,
  "client/unregisterCapability": () => null,
  "window/showMessageRequest": () => null,
  "workspace/workspaceFolders": () => null,
};

export class LspClient {
  private nextId = 1;
  private readonly pending = new Map<Id, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  private readonly listeners = new Map<string, Set<(params: unknown) => void>>();
  private readonly handlers = new Map<string, ServerRequestHandler>();
  private closed = false;

  constructor(private readonly send: (message: Message) => void) {}

  request<T>(method: string, params: unknown): Promise<T> {
    if (this.closed) return Promise.reject(new ResponseError(-32099, "Server stopped"));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.send({ jsonrpc: "2.0", id, method, params });
    });
  }

  notify(method: string, params: unknown): void {
    if (!this.closed) this.send({ jsonrpc: "2.0", method, params });
  }

  on(method: string, listener: (params: unknown) => void): () => void {
    let set = this.listeners.get(method);
    if (!set) this.listeners.set(method, (set = new Set()));
    set.add(listener);
    return () => set.delete(listener);
  }

  onRequest(method: string, handler: ServerRequestHandler): void {
    this.handlers.set(method, handler);
  }

  handle(message: Message): void {
    if (message.method === undefined) {
      const waiter = message.id == null ? undefined : this.pending.get(message.id);
      if (!waiter || message.id == null) return;
      this.pending.delete(message.id);
      if (message.error) waiter.reject(new ResponseError(message.error.code, message.error.message));
      else waiter.resolve(message.result ?? null);
      return;
    }

    if (message.id != null) {
      const handler = this.handlers.get(message.method) ?? DEFAULT_HANDLERS[message.method];
      const reply: Message = handler
        ? { jsonrpc: "2.0", id: message.id, result: handler(message.params) }
        : { jsonrpc: "2.0", id: message.id, error: { code: METHOD_NOT_FOUND, message: `Unhandled: ${message.method}` } };
      this.send(reply);
      return;
    }

    for (const listener of this.listeners.get(message.method) ?? []) listener(message.params);
  }

  // Fails every outstanding request, so nothing awaits a dead server forever.
  close(): void {
    this.closed = true;
    for (const waiter of this.pending.values()) waiter.reject(new ResponseError(-32099, "Server stopped"));
    this.pending.clear();
  }
}
