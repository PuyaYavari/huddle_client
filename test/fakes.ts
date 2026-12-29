import type { ClientMessage, HostMessage, QuestionView, WithoutId } from "@huddle/protocol";
import type { AllowList, Transport } from "../src/session.js";
import type { RunHandle, Workspace } from "../src/workspace.js";

/** Records requests; replies come from a handler the test sets. */
export class FakeTransport implements Transport {
  sent: WithoutId<ClientMessage>[] = [];
  reply: (m: WithoutId<ClientMessage>) => HostMessage | Promise<HostMessage> = () => ({ type: "ok", id: "r", replyTo: "x" });
  async request(m: WithoutId<ClientMessage>): Promise<HostMessage> {
    this.sent.push(m);
    return this.reply(m);
  }
  send(m: WithoutId<ClientMessage>): void {
    this.sent.push(m);
  }
  last<T extends ClientMessage["type"]>(type: T) {
    return this.sent.filter((m) => m.type === type).at(-1) as Extract<WithoutId<ClientMessage>, { type: T }> | undefined;
  }
}

export function question(id: number, extra: Partial<QuestionView> = {}): QuestionView {
  return {
    id,
    topic: "features/0002-x/README.md",
    text: `Question ${id}?`,
    options: [{ label: "Yes", description: "the usual way" }, { label: "No" }, { label: "Maybe" }],
    multiSelect: false,
    clarifications: [],
    ...extra,
  };
}

export function batch(batchId: number, questions: QuestionView[]): Extract<HostMessage, { type: "batch" }> {
  return { type: "batch", id: `b${batchId}`, batchId, questions, deliveredAt: new Date().toISOString() };
}

export const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

export const KEY = { up: "\u001B[A", down: "\u001B[B", right: "\u001B[C", left: "\u001B[D", enter: "\r", esc: "\u001B", ctrlD: "\u0004", back: "\u007F" };

/** A workspace that records what it was asked and runs nothing real. */
export class FakeWorkspace implements Workspace {
  prepared: string[] = [];
  runs: { run: string; cwd?: string }[] = [];
  stash?: string;
  output: string[] = ["line 1", "line 2"];
  exit: number | null = 0;
  hold = false;
  private release?: () => void;
  private cancelled = false;
  async prepare(commit: string) {
    this.prepared.push(commit);
    return this.stash ? { stashed: this.stash } : {};
  }
  run(command: { run: string; cwd?: string }, onOutput: (c: string) => void): RunHandle {
    this.runs.push(command);
    for (const l of this.output) onOutput(l + "\n");
    const done = (async () => {
      if (this.hold) await new Promise<void>((r) => (this.release = r));
      return this.cancelled ? { exitCode: null, error: "cancelled" } : { exitCode: this.exit };
    })();
    return {
      cancel: () => {
        this.cancelled = true;
        this.release?.();
      },
      done,
    };
  }
  finish() {
    this.release?.();
  }
  collect(paths: string[]) {
    return { files: paths.filter((p) => p !== "missing.log").map((p) => ({ path: p, data: Buffer.from("log") })), skipped: paths.filter((p) => p === "missing.log").map((p) => ({ path: p, why: "not there" })) };
  }
  diffResult = { base: "f".repeat(40), diff: "diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-a\n+b\n", binary: [] as string[] };
  async diff() {
    return this.diffResult;
  }
}

export class MemoryAllowList implements AllowList {
  map: Record<string, string> = {};
  isAllowed(_h: string, name: string | undefined, run: string) {
    return name !== undefined && this.map[name] === run;
  }
  allow(_h: string, name: string, run: string) {
    this.map[name] = run;
  }
  changedSinceAllowed(_h: string, name: string | undefined, run: string) {
    return name !== undefined && this.map[name] !== undefined && this.map[name] !== run ? this.map[name]! : null;
  }
}

export function command(commandId: number, extra: Partial<Extract<HostMessage, { type: "command" }>> = {}): Extract<HostMessage, { type: "command" }> {
  return { type: "command", id: `c${commandId}`, commandId, name: "run-game", run: "gradlew runClient", cwd: "mod", files: ["latest.log"], commit: "a".repeat(40), why: "try the urn", ...extra };
}
