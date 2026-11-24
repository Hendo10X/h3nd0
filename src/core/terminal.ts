import { Channel, invoke } from "@tauri-apps/api/core";

// Mirrors the terminal_* commands in src-tauri/src/workspace.rs. Keep them in sync.

export async function spawnTerminal(
  cols: number,
  rows: number,
  onData: (bytes: Uint8Array) => void,
  onExit: (code: number | null) => void,
): Promise<number> {
  const data = new Channel<ArrayBuffer>((buffer) => onData(new Uint8Array(buffer)));
  const exit = new Channel<number | null>(onExit);
  return invoke<number>("terminal_spawn", { cols, rows, onData: data, onExit: exit });
}

export function writeTerminal(id: number, data: string): Promise<void> {
  return invoke("terminal_write", { id, data });
}

export function resizeTerminal(id: number, cols: number, rows: number): Promise<void> {
  return invoke("terminal_resize", { id, cols, rows });
}

export function killTerminal(id: number): Promise<void> {
  return invoke("terminal_kill", { id });
}
