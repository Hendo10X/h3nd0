import { invoke } from "@tauri-apps/api/core";

// Mirrors ProjectInsights in src-tauri/src/insights.rs. Keep them in sync.

export interface LanguageStat {
  name: string;
  files: number;
  lines: number;
}

export interface FileStat {
  rel: string;
  lines: number;
  bytes: number;
}

export interface ProjectInsights {
  files: number;
  lines: number;
  bytes: number;
  languages: LanguageStat[];
  largest: FileStat[];
  truncated: boolean;
  elapsedMs: number;
}

export function projectInsights(): Promise<ProjectInsights> {
  return invoke<ProjectInsights>("project_insights");
}
