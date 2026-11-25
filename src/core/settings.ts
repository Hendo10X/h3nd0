import { invoke } from "@tauri-apps/api/core";
import type { AgentKind } from "./agents";

// Mirrors the settings, secret and agent-list commands in src-tauri/src/workspace.rs.

export type SecretName = "anthropic" | "gemini";

export interface SecretStatus {
  anthropic: boolean;
  gemini: boolean;
}

export interface AvailableAgent {
  kind: AgentKind;
  name: string;
}

export function loadSettings(): Promise<string | null> {
  return invoke<string | null>("load_settings");
}

export function saveSettings(text: string): Promise<void> {
  return invoke("save_settings", { text });
}

// There is no getSecret: once saved, a key can only be replaced or removed from here.
export function secretStatus(): Promise<SecretStatus> {
  return invoke<SecretStatus>("secret_status");
}

export function setSecret(name: SecretName, value: string): Promise<void> {
  return invoke("secret_set", { name, value });
}

export function clearSecret(name: SecretName): Promise<void> {
  return invoke("secret_clear", { name });
}

export function availableAgents(): Promise<AvailableAgent[]> {
  return invoke<AvailableAgent[]>("available_agents");
}
