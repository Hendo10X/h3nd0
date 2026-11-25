import { createSignal } from "solid-js";
import { agentSend, agentStart, agentStop, type AgentKind } from "../core/agents";
import { createEntry, isFsError, readTextFile, writeTextFile } from "../core/fs";
import { basename, isTauri } from "../core/platform";
import { viewFor } from "../editor/Editor";
import type { Documents } from "../workspace/documents";
import { ChangeSet, type ProposedChange } from "./changes";
import { AgentRun, AuthRequiredError, INITIAL_STATE, looksLikeAuthFailure, type AuthMethod, type PermissionRequest, type RunState } from "./run";

type Status = (message: { tone: "info" | "error"; text: string }) => void;

export interface AgentStats {
  runs: number;
  proposed: number;
  accepted: number;
  rejected: number;
}

export const AGENT_LABELS: Record<AgentKind, string> = { claude: "Claude Code", gemini: "Gemini CLI" };

interface Running {
  id: number;
  kind: AgentKind;
  root: string;
  name: string;
  run: AgentRun;
}

// What to do when an agent says "sign in first": its own instructions, plus the API key route.
export function authHint(kind: AgentKind, name: string, methods: readonly AuthMethod[]): string {
  const own = methods.map((m) => m.description ?? m.name).filter(Boolean)[0];
  const key = kind === "claude" ? "an Anthropic API key" : "a Gemini API key";
  return `${name} needs you to sign in. ${own ? `${own}, or add` : "Add"} ${key} in Settings (Ctrl+,), then try again.`;
}

// Keeps the file's own line endings when an agent wrote plain "\n" text into a CRLF file.
export function matchLineEndings(original: string, proposed: string): string {
  if (!original.includes("\r\n") || proposed.includes("\r\n")) return proposed;
  return proposed.replace(/\n/g, "\r\n");
}

export function createAgentController(deps: {
  root: () => string | null;
  documents: Documents;
  status: Status;
  stats: () => Record<string, AgentStats>;
  setStats: (update: (prev: Record<string, AgentStats>) => Record<string, AgentStats>) => void;
}) {
  const [state, setState] = createSignal<RunState | null>(null);
  const [agentName, setAgentName] = createSignal("");
  const [permission, setPermission] = createSignal<{ request: PermissionRequest; resolve: (id: string | null) => void } | null>(null);
  const [changes, setChanges] = createSignal<ProposedChange[]>([]);
  const changeSet = new ChangeSet();
  let running: Running | null = null;

  const bump = (name: string, field: keyof AgentStats, by = 1) =>
    deps.setStats((prev) => {
      const current = prev[name] ?? { runs: 0, proposed: 0, accepted: 0, rejected: 0 };
      return { ...prev, [name]: { ...current, [field]: current[field] + by } };
    });

  async function readCurrent(path: string): Promise<string> {
    const live = viewFor(path)?.state ?? deps.documents.get(path)?.state;
    if (live) return live.doc.toString();
    return (await readTextFile(path)).text;
  }

  function stop() {
    permission()?.resolve(null);
    setPermission(null);
    if (running) void agentStop(running.id);
    running = null;
  }

  async function ensure(kind: AgentKind): Promise<Running | null> {
    const root = deps.root();
    if (!root) {
      deps.status({ tone: "error", text: "Open a folder first: agents work inside a folder" });
      return null;
    }
    if (running && running.kind === kind && running.root === root) return running;
    stop();

    let run: AgentRun | null = null;
    const started = await agentStart(
      kind,
      (message) => run?.client.handle(message as Parameters<AgentRun["client"]["handle"]>[0]),
      () => {
        run?.client.close();
        if (running?.run === run) {
          running = null;
          if (state()?.status === "working") run?.fail("The agent stopped unexpectedly");
        }
      },
    );
    if (started.status === "missing") {
      deps.status({ tone: "error", text: started.hint });
      return null;
    }
    const id = started.id;
    run = new AgentRun((message) => void agentSend(id, message), {
      root,
      readFile: readCurrent,
      overlay: (path) => changeSet.overlay(path),
      propose: (path, original, proposed, isNew) => {
        const fresh = !changeSet.get(path);
        changeSet.propose(path, original, proposed, isNew, started.name);
        if (fresh && changeSet.get(path)) bump(started.name, "proposed");
        setChanges(changeSet.list());
      },
      askPermission: (request) => new Promise((resolve) => setPermission({ request, resolve })),
    }, setState);
    running = { id, kind, root, name: started.name, run };
    setAgentName(started.name);
    try {
      await run.start();
      return running;
    } catch (err) {
      const message =
        err instanceof AuthRequiredError
          ? authHint(kind, started.name, err.methods)
          : `${started.name} couldn't start: ${err instanceof Error ? err.message : String(err)}`;
      run.fail(message);
      deps.status({ tone: "error", text: message });
      stop();
      return null;
    }
  }

  async function ask(kind: AgentKind, text: string) {
    if (!isTauri()) return deps.status({ tone: "error", text: "Agents need the desktop app: pnpm tauri dev" });
    setAgentName(AGENT_LABELS[kind]);
    setState(INITIAL_STATE);
    const agent = await ensure(kind);
    // On failure the card stays, showing why (e.g. sign-in needed); dismiss closes it.
    if (!agent) return;
    bump(agent.name, "runs");
    await agent.run.prompt(text);

    const after = state();
    if (after && looksLikeAuthFailure(after)) {
      // The process checked sign-in when it started; a fresh one will see a login made since.
      agent.run.fail(authHint(kind, agent.name, []));
      stop();
    } else if (after?.status === "failed") {
      stop();
    }
  }

  function answerPermission(optionId: string | null) {
    permission()?.resolve(optionId);
    setPermission(null);
  }

  function cancel() {
    running?.run.cancel();
    answerPermission(null);
  }

  // Accepting writes the reviewed text (which may have had chunks reverted) to disk.
  async function accept(path: string, text: string) {
    const change = changeSet.get(path);
    if (!change) return;
    const content = matchLineEndings(change.original, text);
    try {
      if (change.isNew) {
        const dir = path.slice(0, Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/")));
        await createEntry(dir, basename(path), false);
      }
      await writeTextFile(path, content);
      changeSet.remove(path);
      setChanges(changeSet.list());
      bump(change.agent, "accepted");
    } catch (err) {
      deps.status({ tone: "error", text: `${basename(path)}: ${isFsError(err) ? err.message : String(err)}` });
    }
  }

  function reject(path: string) {
    const change = changeSet.get(path);
    if (!change) return;
    changeSet.remove(path);
    setChanges(changeSet.list());
    bump(change.agent, "rejected");
  }

  return { state, agentName, permission, changes, ask, cancel, stop, answerPermission, accept, reject, dismiss: () => setState(null) };
}

export type AgentController = ReturnType<typeof createAgentController>;
