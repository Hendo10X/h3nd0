import { Channel, invoke } from "@tauri-apps/api/core";

// Mirrors the lsp_* commands in src-tauri/src/workspace.rs. Keep them in sync.

export type ServerFamily = "typescript" | "python" | "go";

export type LspStart =
  | { status: "started"; id: number; name: string; root: string }
  | { status: "missing" }
  | { status: "untrusted"; name: string };

export function lspStart(
  family: ServerFamily,
  onMessage: (message: unknown) => void,
  onExit: () => void,
): Promise<LspStart> {
  return invoke<LspStart>("lsp_start", {
    family,
    onMessage: new Channel<unknown>(onMessage),
    onExit: new Channel<null>(() => onExit()),
  });
}

export function trustWorkspace(): Promise<void> {
  return invoke("trust_workspace");
}

export function lspSend(id: number, message: unknown): Promise<void> {
  return invoke("lsp_send", { id, message: JSON.stringify(message) });
}

export function lspStop(id: number): Promise<void> {
  return invoke("lsp_stop", { id });
}
