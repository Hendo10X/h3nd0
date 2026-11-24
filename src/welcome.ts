/**
 * Placeholder buffer shown until the Rust core can open real files (lesson 03+).
 * Kept as a plain string so the editor has something to highlight.
 */
export const WELCOME_PATH = "welcome.ts";

export const WELCOME_DOC = `// h3nd0 — the editor is just for code.
// Agents are workers you send off and review, not sidekicks you talk to.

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
