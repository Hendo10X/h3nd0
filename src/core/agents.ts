import { Channel, invoke } from "@tauri-apps/api/core";

// Mirrors the agent_* commands in src-tauri/src/workspace.rs. Keep them in sync.

export type AgentKind = "claude" | "gemini";

export type AgentStart = { status: "started"; id: number; name: string; root: string } | { status: "missing"; hint: string };

export function agentStart(kind: AgentKind, onMessage: (message: unknown) => void, onExit: () => void): Promise<AgentStart> {
  return invoke<AgentStart>("agent_start", {
    kind,
    onMessage: new Channel<unknown>(onMessage),
    onExit: new Channel<null>(() => onExit()),
  });
}

export function agentSend(id: number, message: unknown): Promise<void> {
  return invoke("agent_send", { id, message: JSON.stringify(message) });
}

export function agentStop(id: number): Promise<void> {
  return invoke("agent_stop", { id });
}
