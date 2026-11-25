import { describe, expect, it } from "vitest";
import type { Message } from "../core/jsonrpc";
import { ChangeSet, diffStats } from "./changes";
import { authHint, matchLineEndings } from "./controller";
import { AgentRun, INITIAL_STATE, applyUpdate, looksLikeAuthFailure, resolveAgentPath, type AgentHost, type RunState } from "./run";

const ROOT = "D:\\p";

// A fake agent: records what h3nd0 sends and lets the test play the agent's replies.
function harness(files: Record<string, string> = {}) {
  const sent: Message[] = [];
  const changes = new ChangeSet();
  const states: RunState[] = [];
  let permission: string | null = "allow";
  const host: AgentHost = {
    root: ROOT,
    readFile: async (path) => {
      if (!(path in files)) throw new Error("missing");
      return files[path]!;
    },
    overlay: (path) => changes.overlay(path),
    propose: (path, original, proposed, isNew) => changes.propose(path, original, proposed, isNew, "Fake"),
    askPermission: async () => permission,
  };
  const run = new AgentRun((m) => sent.push(m), host, (s) => states.push(s));
  const agentRequest = (id: number, method: string, params: unknown) => run.client.handle({ jsonrpc: "2.0", id, method, params });
  const reply = (id: number) => sent.find((m) => m.id === id && m.method === undefined);
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return { run, sent, changes, states, agentRequest, reply, tick, setPermission: (p: string | null) => (permission = p) };
}

describe("AgentRun", () => {
  it("initializes advertising file read and write, then opens a session in the folder", async () => {
    const h = harness();
    const started = h.run.start();
    expect(h.sent[0]).toMatchObject({ method: "initialize", params: { clientCapabilities: { fs: { readTextFile: true, writeTextFile: true } } } });
    h.run.client.handle({ jsonrpc: "2.0", id: h.sent[0]!.id!, result: { protocolVersion: 1 } });
    await h.tick();
    expect(h.sent[1]).toMatchObject({ method: "session/new", params: { cwd: ROOT } });
    h.run.client.handle({ jsonrpc: "2.0", id: h.sent[1]!.id!, result: { sessionId: "s1" } });
    await started;
  });

  it("turns writes into proposals instead of disk changes", async () => {
    const h = harness({ "D:\\p\\a.ts": "old\n" });
    h.agentRequest(100, "fs/write_text_file", { path: "D:/p/a.ts", content: "new\n" });
    await h.tick();
    expect(h.reply(100)).toMatchObject({ result: null });
    expect(h.changes.get("D:\\p\\a.ts")).toMatchObject({ original: "old\n", proposed: "new\n", isNew: false });
  });

  it("shows the agent its own proposed text when it reads the file again", async () => {
    const h = harness({ "D:\\p\\a.ts": "old" });
    h.agentRequest(1, "fs/write_text_file", { path: "D:\\p\\a.ts", content: "new" });
    await h.tick();
    h.agentRequest(2, "fs/read_text_file", { path: "D:\\p\\a.ts" });
    await h.tick();
    expect(h.reply(2)).toMatchObject({ result: { content: "new" } });
  });

  it("marks writes to missing files as new files", async () => {
    const h = harness();
    h.agentRequest(1, "fs/write_text_file", { path: "D:\\p\\fresh.ts", content: "x" });
    await h.tick();
    expect(h.changes.get("D:\\p\\fresh.ts")).toMatchObject({ isNew: true, original: "" });
  });

  it("refuses paths outside the open folder", async () => {
    const h = harness();
    h.agentRequest(1, "fs/write_text_file", { path: "C:\\Windows\\evil.txt", content: "x" });
    h.agentRequest(2, "fs/read_text_file", { path: "D:\\p-other\\secret" });
    await h.tick();
    expect(h.reply(1)?.error).toBeDefined();
    expect(h.reply(2)?.error).toBeDefined();
    expect(h.changes.size).toBe(0);
  });

  it("reads honour line and limit", async () => {
    const h = harness({ "D:\\p\\a.ts": "1\n2\n3\n4" });
    h.agentRequest(1, "fs/read_text_file", { path: "D:\\p\\a.ts", line: 2, limit: 2 });
    await h.tick();
    expect(h.reply(1)).toMatchObject({ result: { content: "2\n3" } });
  });

  it("answers permission requests with the user's choice, or cancelled", async () => {
    const h = harness();
    h.agentRequest(1, "session/request_permission", { toolCall: { title: "Run tests" }, options: [{ optionId: "allow", name: "Allow", kind: "allow_once" }] });
    await h.tick();
    expect(h.reply(1)).toMatchObject({ result: { outcome: { outcome: "selected", optionId: "allow" } } });
    h.setPermission(null);
    h.agentRequest(2, "session/request_permission", { options: [] });
    await h.tick();
    expect(h.reply(2)).toMatchObject({ result: { outcome: { outcome: "cancelled" } } });
  });
});

describe("applyUpdate", () => {
  it("streams message chunks and tracks tool calls by id", () => {
    let s = applyUpdate(INITIAL_STATE, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Hel" } });
    s = applyUpdate(s, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "lo" } });
    s = applyUpdate(s, { sessionUpdate: "tool_call", toolCallId: "t1", title: "Edit a.ts", kind: "edit", status: "pending" });
    s = applyUpdate(s, { sessionUpdate: "tool_call_update", toolCallId: "t1", status: "completed" });
    expect(s.message).toBe("Hello");
    expect(s.tools).toEqual([{ id: "t1", title: "Edit a.ts", kind: "edit", status: "completed" }]);
  });

  it("ignores updates it doesn't know", () => {
    expect(applyUpdate(INITIAL_STATE, { sessionUpdate: "available_commands_update" })).toBe(INITIAL_STATE);
  });
});

describe("ChangeSet", () => {
  it("keeps the first original across repeated writes", () => {
    const c = new ChangeSet();
    c.propose("a", "v1", "v2", false, "A");
    c.propose("a", "v2", "v3", false, "A");
    expect(c.get("a")).toMatchObject({ original: "v1", proposed: "v3" });
  });

  it("drops a change that ends up back at the original", () => {
    const c = new ChangeSet();
    c.propose("a", "v1", "v2", false, "A");
    c.propose("a", "v2", "v1", false, "A");
    expect(c.size).toBe(0);
  });
});

describe("resolveAgentPath and diffStats", () => {
  it("accepts forward slashes and lower-case drives inside the root", () => {
    expect(resolveAgentPath("d:/p/src/a.ts", ROOT)).toBe("D:\\p\\src\\a.ts");
    expect(resolveAgentPath("D:\\elsewhere\\a.ts", ROOT)).toBeNull();
  });

  it("counts whole lines even when a change straddles a line break", () => {
    const original = "function search(q) {\n  return run(q);\n}\n";
    const proposed = "const MS = 200;\n\nfunction search(q) {\n  if (!q) return [];\n  return run(q);\n}\n";
    expect(diffStats(original, proposed)).toEqual({ added: 3, removed: 0 });
  });

  it("counts added and removed lines", () => {
    expect(diffStats("a\nb\nc\n", "a\nB\nc\nd\n")).toEqual({ added: 2, removed: 1 });
  });
});

describe("matchLineEndings", () => {
  it("keeps CRLF files CRLF when the agent wrote plain newlines", () => {
    expect(matchLineEndings("a\r\nb\r\n", "a\nB\n")).toBe("a\r\nB\r\n");
  });

  it("leaves LF files and already-CRLF text alone", () => {
    expect(matchLineEndings("a\nb", "a\nc")).toBe("a\nc");
    expect(matchLineEndings("a\r\n", "x\r\n")).toBe("x\r\n");
  });
});

describe("sign-in", () => {
  it("turns ACP's auth error into the agent's own instructions plus the API key route", async () => {
    const h = harness();
    const started = h.run.start();
    h.run.client.handle({ jsonrpc: "2.0", id: h.sent[0]!.id!, result: { authMethods: [{ id: "claude-login", name: "Log in", description: "Run `claude /login` in the terminal" }] } });
    await h.tick();
    h.run.client.handle({ jsonrpc: "2.0", id: h.sent[1]!.id!, error: { code: -32000, message: "Authentication required" } });
    await expect(started).rejects.toMatchObject({ methods: [{ id: "claude-login" }] });
  });

  it("writes a hint that names both ways to sign in", () => {
    const hint = authHint("claude", "Claude Code", [{ id: "x", name: "Log in", description: "Run `claude /login` in the terminal" }]);
    expect(hint).toContain("claude /login");
    expect(hint).toContain("Anthropic API key");
  });
});

describe("looksLikeAuthFailure", () => {
  it("catches a login problem reported as a normal reply", () => {
    expect(looksLikeAuthFailure({ message: "Not logged in · Please run /login", tools: [] })).toBe(true);
    expect(looksLikeAuthFailure({ message: "Invalid API key · Fix external API key", tools: [] })).toBe(true);
  });

  it("ignores real work that merely mentions logging in", () => {
    const tool = { id: "1", title: "Edit auth.ts", kind: "edit", status: "completed" };
    expect(looksLikeAuthFailure({ message: "I fixed the 'not logged in' redirect.", tools: [tool] })).toBe(false);
    expect(looksLikeAuthFailure({ message: "Here is your README.", tools: [] })).toBe(false);
  });
});
