import { Channel, invoke } from "@tauri-apps/api/core";

// Mirrors the lsp_* commands in src-tauri/src/workspace.rs. Keep them in sync.

export type ServerFamily = "typescript" | "python" | "go";

export interface LspStarted {
  id: number;
  name: string;
  root: string;
}

export function lspStart(
  family: ServerFamily,
  onMessage: (message: unknown) => void,
  onExit: () => void,
): Promise<LspStarted | null> {
  return invoke<LspStarted | null>("lsp_start", {
    family,
    onMessage: new Channel<unknown>(onMessage),
    onExit: new Channel<null>(() => onExit()),
  });
}

export function lspSend(id: number, message: unknown): Promise<void> {
  return invoke("lsp_send", { id, message: JSON.stringify(message) });
}

export function lspStop(id: number): Promise<void> {
  return invoke("lsp_stop", { id });
}
