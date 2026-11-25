// A minimal JSON-RPC 2.0 peer: matches responses to requests and answers requests the other
// side sends. Shared by language servers (LSP) and agents (ACP). Transport-agnostic, so
// tests drive it with plain objects.

type Id = number | string;

export interface Message {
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
const INTERNAL_ERROR = -32603;

// A handler may answer later (a Promise): agents ask questions the user has to answer.
export type RequestHandler = (params: unknown) => unknown | Promise<unknown>;

export class JsonRpcClient {
  private nextId = 1;
  private readonly pending = new Map<Id, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  private readonly listeners = new Map<string, Set<(params: unknown) => void>>();
  private readonly handlers = new Map<string, RequestHandler>();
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

  onRequest(method: string, handler: RequestHandler): void {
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
      const id = message.id;
      const handler = this.handlers.get(message.method);
      if (!handler) {
        this.send({ jsonrpc: "2.0", id, error: { code: METHOD_NOT_FOUND, message: `Unhandled: ${message.method}` } });
        return;
      }
      Promise.resolve()
        .then(() => handler(message.params))
        .then(
          (result) => this.closed || this.send({ jsonrpc: "2.0", id, result: result ?? null }),
          (err: unknown) =>
            this.closed ||
            this.send({ jsonrpc: "2.0", id, error: { code: err instanceof ResponseError ? err.code : INTERNAL_ERROR, message: String(err instanceof Error ? err.message : err) } }),
        );
      return;
    }

    for (const listener of this.listeners.get(message.method) ?? []) listener(message.params);
  }

  // Fails every outstanding request, so nothing awaits a dead peer forever.
  close(): void {
    this.closed = true;
    for (const waiter of this.pending.values()) waiter.reject(new ResponseError(-32099, "Server stopped"));
    this.pending.clear();
  }
}
