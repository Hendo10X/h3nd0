import type { TextFile } from "./core/fs";

/**
 * Buffer shown at launch, before any file is opened.
 * Has the same shape as a file read from disk, so the editor treats it no differently.
 */
const text = `// h3nd0 — the editor is just for code.
// Agents are workers you send off and review, not sidekicks you talk to.
//
// Ctrl+O (Cmd+O on macOS) opens a file.

interface Agent {
  name: string;
  command: string;
  trusted: boolean; // off by default: every edit is reviewed first
}

type Hunk = { file: string; from: number; to: number; text: string };

export async function review(agent: Agent, hunks: Hunk[]): Promise<Hunk[]> {
  if (agent.trusted) return hunks;

  const accepted: Hunk[] = [];
  for (const hunk of hunks) {
    if (await ask(\`Apply change to \${hunk.file}?\`)) accepted.push(hunk);
  }
  return accepted;
}

declare function ask(question: string): Promise<boolean>;

const LIMITS = { ramMb: 80, installerMb: 15, coldStartMs: 400 } as const;
`;

export const WELCOME_FILE: TextFile = {
  path: "welcome.ts",
  text,
  sizeBytes: new TextEncoder().encode(text).length,
};
