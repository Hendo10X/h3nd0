import { JsonRpcClient, ResponseError, type Message } from "../core/jsonrpc";
import { isWithin } from "../core/platform";

// The client side of the Agent Client Protocol (ACP) for one agent process.
// h3nd0 advertises file read/write, so the agent's edits come to us instead of the disk.

export interface ToolCall {
  id: string;
  title: string;
  kind: string;
  status: string;
}

export interface PlanEntry {
  content: string;
  status: string;
}

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: string;
}

export interface PermissionRequest {
  title: string;
  options: PermissionOption[];
}

export interface AuthMethod {
  id: string;
  name: string;
  description?: string;
}

// ACP's "sign in first" error code.
export const AUTH_REQUIRED = -32000;

export class AuthRequiredError extends Error {
  constructor(readonly methods: AuthMethod[]) {
    super("Authentication required");
  }
}

// Some agents report a missing login as an ordinary reply instead of ACP's auth error.
// Claude's engine answers "Not logged in · Please run /login" and finishes "successfully".
export function looksLikeAuthFailure(state: Pick<RunState, "message" | "tools">): boolean {
  return state.tools.length === 0 && /not logged in|please run \/login|invalid api key|authentication (failed|required)/i.test(state.message);
}

export const isAuthError = (err: unknown) =>
  err instanceof ResponseError && (err.code === AUTH_REQUIRED || /auth/i.test(err.message));

export type RunStatus = "starting" | "working" | "done" | "failed" | "stopped";

export interface RunState {
  status: RunStatus;
  message: string;
  tools: ToolCall[];
  plan: PlanEntry[];
  error: string | null;
}

export const INITIAL_STATE: RunState = { status: "starting", message: "", tools: [], plan: [], error: null };

export interface AgentHost {
  root: string;
  // Current text: the open editor's buffer if any, else the disk. Rejects if the file doesn't exist.
  readFile(path: string): Promise<string>;
  overlay(path: string): string | undefined;
  propose(path: string, original: string, proposed: string, isNew: boolean): void;
  askPermission(request: PermissionRequest): Promise<string | null>;
}

type Update = { sessionUpdate: string; [key: string]: unknown };

const textOf = (content: unknown) =>
  content && typeof content === "object" && (content as { type?: string }).type === "text" ? String((content as { text?: unknown }).text ?? "") : "";

// Folds one session/update notification into the run's visible state.
export function applyUpdate(state: RunState, update: Update): RunState {
  switch (update.sessionUpdate) {
    case "agent_message_chunk":
      return { ...state, message: state.message + textOf(update.content) };
    case "tool_call": {
      const call: ToolCall = {
        id: String(update.toolCallId),
        title: String(update.title ?? "Tool"),
        kind: String(update.kind ?? "other"),
        status: String(update.status ?? "pending"),
      };
      return { ...state, tools: [...state.tools.filter((t) => t.id !== call.id), call] };
    }
    case "tool_call_update":
      return {
        ...state,
        tools: state.tools.map((t) =>
          t.id === String(update.toolCallId)
            ? { ...t, status: String(update.status ?? t.status), title: update.title ? String(update.title) : t.title }
            : t,
        ),
      };
    case "plan":
      return {
        ...state,
        plan: ((update.entries as { content?: unknown; status?: unknown }[] | undefined) ?? []).map((e) => ({
          content: String(e.content ?? ""),
          status: String(e.status ?? "pending"),
        })),
      };
    default:
      return state;
  }
}

// Agents may send "D:/a/b" or "d:\\a\\b"; compare in the root's own spelling.
export function resolveAgentPath(path: string, root: string): string | null {
  const windows = root.includes("\\");
  let normalized = windows ? path.replace(/\//g, "\\") : path;
  if (windows && /^[a-z]:/.test(normalized)) normalized = normalized[0]!.toUpperCase() + normalized.slice(1);
  return isWithin(normalized, root) ? normalized : null;
}

function sliceLines(text: string, line?: number, limit?: number): string {
  if (line === undefined && limit === undefined) return text;
  const lines = text.split("\n");
  const start = Math.max(0, (line ?? 1) - 1);
  return lines.slice(start, limit === undefined ? undefined : start + limit).join("\n");
}

export class AgentRun {
  readonly client: JsonRpcClient;
  private sessionId: string | null = null;
  private state: RunState = INITIAL_STATE;

  constructor(
    send: (message: Message) => void,
    private readonly host: AgentHost,
    private readonly onState: (state: RunState) => void,
  ) {
    this.client = new JsonRpcClient(send);

    this.client.on("session/update", (params) => {
      const { update } = params as { update: Update };
      this.set(applyUpdate(this.state, update));
    });

    this.client.onRequest("fs/read_text_file", async (params) => {
      const { path, line, limit } = params as { path: string; line?: number; limit?: number };
      const resolved = resolveAgentPath(path, host.root);
      if (!resolved) throw new ResponseError(-32602, "Path is outside the open folder");
      const text = host.overlay(resolved) ?? (await host.readFile(resolved));
      return { content: sliceLines(text, line, limit) };
    });

    // The heart of h3nd0's agent model: a write becomes a proposal you review, not a disk change.
    this.client.onRequest("fs/write_text_file", async (params) => {
      const { path, content } = params as { path: string; content: string };
      const resolved = resolveAgentPath(path, host.root);
      if (!resolved) throw new ResponseError(-32602, "Path is outside the open folder");
      let original = "";
      let isNew = false;
      try {
        original = await host.readFile(resolved);
      } catch {
        isNew = true;
      }
      host.propose(resolved, original, content, isNew);
      return null;
    });

    this.client.onRequest("session/request_permission", async (params) => {
      const { toolCall, options } = params as { toolCall?: { title?: string }; options: PermissionOption[] };
      const choice = await host.askPermission({ title: String(toolCall?.title ?? "The agent wants to run a tool"), options });
      return choice === null ? { outcome: { outcome: "cancelled" } } : { outcome: { outcome: "selected", optionId: choice } };
    });
  }

  private set(state: RunState) {
    this.state = state;
    this.onState(state);
  }

  async start(): Promise<void> {
    const init = await this.client.request<{ authMethods?: AuthMethod[] }>("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: true, writeTextFile: true }, terminal: false },
    });
    try {
      const session = await this.client.request<{ sessionId: string }>("session/new", { cwd: this.host.root, mcpServers: [] });
      this.sessionId = session.sessionId;
    } catch (err) {
      throw isAuthError(err) ? new AuthRequiredError(init.authMethods ?? []) : err;
    }
  }

  async prompt(text: string): Promise<void> {
    if (!this.sessionId) throw new Error("Agent session not started");
    this.set({ ...this.state, status: "working", message: "", error: null });
    try {
      const result = await this.client.request<{ stopReason?: string }>("session/prompt", {
        sessionId: this.sessionId,
        prompt: [{ type: "text", text }],
      });
      this.set({ ...this.state, status: result.stopReason === "cancelled" ? "stopped" : "done" });
    } catch (err) {
      const error = isAuthError(err) ? "Authentication required" : err instanceof Error ? err.message : String(err);
      this.set({ ...this.state, status: "failed", error });
    }
  }

  cancel(): void {
    if (this.sessionId) this.client.notify("session/cancel", { sessionId: this.sessionId });
  }

  fail(message: string): void {
    this.set({ ...this.state, status: "failed", error: message });
  }
}
