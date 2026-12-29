// The client's state for the screens (client 0002): host status, the waiting count, the
// batch being answered with its drafts (kept on disk, so a reconnect or restart restores
// them, host 0001 decision 8), collisions, the lead's replies and notices. No UI code here.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AnswerInput, HostMessage, QuestionView, Role, WithoutId, ClientMessage } from "@huddle/protocol";
import * as allowlist from "./allowlist.js";
import { configDir } from "./config.js";
import type { RunHandle, Workspace } from "./workspace.js";

export type StatusBody = { state: "running" | "paused" | "shutting_down"; reason?: string; online: { name: string; role: Role }[] };
export type CollisionMsg = Extract<HostMessage, { type: "collision" }>;
export type ApprovalMsg = Extract<HostMessage, { type: "approval" }>;
export type CommandMsg = Extract<HostMessage, { type: "command" }>;

/** A command from the host and how far it got (client 0003). */
export interface CommandState {
  msg: CommandMsg;
  phase: "asking" | "preparing" | "running" | "sending" | "done";
  /** The last lines of output, for the screen. */
  lines: string[];
  /** Set when the command text changed since it was always allowed (host 0004 decision 8). */
  changedFrom?: string;
  result?: string;
}

/** The allow-list, injectable for tests. */
export interface AllowList {
  isAllowed(host: string, name: string | undefined, run: string): boolean;
  allow(host: string, name: string, run: string): void;
  changedSinceAllowed(host: string, name: string | undefined, run: string): string | null;
}

/** How the developer handles one question; the recommended option is pre-selected (client 0002 decision 1). */
export type Draft =
  | { kind: "answer"; choices: number[]; other?: string }
  | { kind: "skip"; reason: string }
  | { kind: "pass"; reason?: string };

export interface BatchState {
  batchId: number;
  questions: QuestionView[];
  drafts: Record<number, Draft>;
}

export interface Notice {
  at: string;
  text: string;
  kind: "info" | "lead" | "warn";
}

export interface SessionState {
  connection: "connecting" | "connected" | "offline" | "refused";
  retryInMs?: number;
  refusedMessage?: string;
  me: { name: string; role: Role } | null;
  status: StatusBody | null;
  waiting: { count: number; topics: number };
  batch: BatchState | null;
  collisions: CollisionMsg[];
  /** Outward steps the host's Claude asks the owner to approve (host 0003 decision 4). */
  approvals: ApprovalMsg[];
  /** Commands from the host, oldest first (client 0003). */
  commands: CommandState[];
  notices: Notice[];
  busy: boolean;
}

/** What the session needs from the connection; the tests use a fake. */
export interface Transport {
  request(message: WithoutId<ClientMessage>): Promise<HostMessage>;
  /** Fire and forget (command output). */
  send(message: WithoutId<ClientMessage>): void;
}

export interface SessionOptions {
  /** The client's clone of the host's codebase; without it commands are declined. */
  workspace?: Workspace;
  /** The host's address, for the allow-list. */
  host?: string;
  allowList?: AllowList;
}

export function defaultDraft(q: QuestionView): Draft {
  return { kind: "answer", choices: [0] };
}

/** A draft that can be submitted as it is. */
export function draftComplete(q: QuestionView, d: Draft | undefined): boolean {
  if (!d) return false;
  if (d.kind === "skip") return d.reason.trim().length > 0;
  if (d.kind === "pass") return true;
  return d.choices.length > 0 || (d.other?.trim().length ?? 0) > 0;
}

export function describeDraft(q: QuestionView, d: Draft | undefined): string {
  if (!d) return "not answered";
  if (d.kind === "skip") return `skip: ${d.reason || "(reason needed)"}`;
  if (d.kind === "pass") return `ask someone else${d.reason ? `: ${d.reason}` : ""}`;
  const parts = d.choices.map((c) => q.options[c]?.label ?? "?");
  if (d.other) parts.push(`Other: ${d.other.replace(/\n/g, " / ")}`);
  return parts.join("; ") || "nothing chosen";
}

export class Session {
  private state: SessionState = {
    connection: "connecting",
    me: null,
    status: null,
    waiting: { count: 0, topics: 0 },
    batch: null,
    collisions: [],
    approvals: [],
    commands: [],
    notices: [],
    busy: false,
  };
  private listeners = new Set<() => void>();

  private readonly runs = new Map<number, RunHandle>();
  /** Results waiting for the connection to come back. */
  private unsent: WithoutId<ClientMessage>[] = [];

  constructor(
    private readonly transport: Transport,
    /** Where drafts are kept, per host; null keeps them in memory only. */
    private readonly draftFile: string | null = null,
    private readonly options: SessionOptions = {},
  ) {}

  static draftFileFor(address: string): string {
    return join(configDir(), "drafts", `${address.replace(/[^a-z0-9]+/gi, "_")}.json`);
  }

  // ---- store for React (useSyncExternalStore) ------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): SessionState => this.state;

  private set(patch: Partial<SessionState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  notice(text: string, kind: Notice["kind"] = "info"): void {
    const notices = [...this.state.notices, { at: new Date().toLocaleTimeString(), text, kind }].slice(-6);
    this.set({ notices });
  }

  // ---- connection events -------------------------------------------------------

  welcomed(w: Extract<HostMessage, { type: "welcome" }>): void {
    this.set({ connection: "connected", me: w.developer, status: w.status, retryInMs: undefined });
    void this.flushUnsent();
  }

  disconnected(retryInMs: number): void {
    // Host off means work stops (product decision 15); the batch and drafts stay.
    this.set({ connection: "offline", retryInMs, status: null });
  }

  refused(message: string): void {
    this.set({ connection: "refused", refusedMessage: message });
  }

  /** Every message from the host that isn't a reply to a request. */
  handle(m: HostMessage): void {
    switch (m.type) {
      case "status":
        return this.set({ status: { state: m.state, reason: m.reason, online: m.online } });
      case "waiting":
        return this.set({ waiting: { count: m.count, topics: m.topics } });
      case "batch":
        return this.receiveBatch(m);
      case "batch.none":
        return this.notice("No questions are waiting for you right now.");
      case "batch.withdrawn": {
        const b = this.state.batch;
        if (!b || b.batchId !== m.batchId) return;
        const questions = b.questions.filter((q) => !m.questionIds.includes(q.id));
        this.notice(`${m.questionIds.length === 1 ? "A question was" : "Questions were"} taken back: ${m.reason}`, "warn");
        if (questions.length === 0) {
          this.set({ batch: null });
          this.saveDrafts(null);
        } else this.setBatch({ ...b, questions });
        return;
      }
      case "batch.updated": {
        const b = this.state.batch;
        if (!b || b.batchId !== m.batchId) return;
        const old = b.questions.find((q) => q.id === m.question.id);
        const drafts = { ...b.drafts };
        // New options make old choices meaningless: back to the recommendation.
        if (old && JSON.stringify(old.options) !== JSON.stringify(m.question.options)) drafts[m.question.id] = defaultDraft(m.question);
        const latest = m.question.clarifications.at(-1);
        if (latest?.reply) this.notice(`The lead replied about Q${m.question.id}: ${latest.reply}`, "lead");
        this.setBatch({ ...b, drafts, questions: b.questions.map((q) => (q.id === m.question.id ? m.question : q)) });
        return;
      }
      case "clarification.reply":
        return this.notice(`The lead replied about Q${m.questionId} ("${short(m.text)}"): ${m.reply}`, "lead");
      case "lead.reply":
        return this.notice(`The lead replied to "${short(m.message)}": ${m.reply}`, "lead");
      case "collision":
        return this.set({ collisions: [...this.state.collisions.filter((c) => c.collisionId !== m.collisionId), m] });
      case "command":
        return this.commandArrived(m);
      case "command.cancel": {
        const run = this.runs.get(m.commandId);
        if (run) {
          run.cancel();
          this.notice(`The host stopped command ${m.commandId}.`, "warn");
        }
        return;
      }
      case "recommendation.outcome":
        return this.notice(
          m.accepted
            ? `Your recommendation ${m.recommendationId} was taken${m.commit ? ` (${m.commit.slice(0, 7)})` : ""}: ${m.reason}`
            : `Your recommendation ${m.recommendationId} wasn't taken: ${m.reason}`,
          m.accepted ? "lead" : "warn",
        );
      case "approval":
        return this.set({ approvals: [...this.state.approvals.filter((a) => a.approvalId !== m.approvalId), m] });
      case "collision.settled":
        this.notice(`Collision settled (${m.how === "agreed" ? "you agreed" : "the owner decided"}): ${m.outcome}`);
        return this.set({ collisions: this.state.collisions.filter((c) => c.collisionId !== m.collisionId) });
    }
  }

  private receiveBatch(m: Extract<HostMessage, { type: "batch" }>): void {
    const saved = this.loadDrafts();
    const restored = saved && saved.batchId === m.batchId ? saved.drafts : {};
    const drafts: Record<number, Draft> = {};
    for (const q of m.questions) drafts[q.id] = restored[q.id] ?? this.state.batch?.drafts[q.id] ?? defaultDraft(q);
    this.setBatch({ batchId: m.batchId, questions: m.questions, drafts });
  }

  private setBatch(batch: BatchState): void {
    this.set({ batch });
    this.saveDrafts(batch);
  }

  // ---- actions from the screens ------------------------------------------------

  setDraft(questionId: number, draft: Draft): void {
    const b = this.state.batch;
    if (!b) return;
    this.setBatch({ ...b, drafts: { ...b.drafts, [questionId]: draft } });
  }

  /** "Get next question batch". */
  async requestBatch(): Promise<void> {
    await this.run(async () => {
      const reply = await this.transport.request({ type: "batch.request" });
      this.handle(reply);
    });
  }

  canSubmit(): boolean {
    const b = this.state.batch;
    return !!b && b.questions.every((q) => draftComplete(q, b.drafts[q.id]));
  }

  /** Submit, or Submit and get next batch (product decision 21). */
  async submit(next: boolean): Promise<boolean> {
    const b = this.state.batch;
    if (!b || !this.canSubmit()) return false;
    const answers: AnswerInput[] = b.questions.map((q) => {
      const d = b.drafts[q.id]!;
      if (d.kind === "skip") return { kind: "skip", questionId: q.id, reason: d.reason.trim() };
      if (d.kind === "pass") return { kind: "pass", questionId: q.id, ...(d.reason?.trim() ? { reason: d.reason.trim() } : {}) };
      return { kind: "answer", questionId: q.id, choices: d.choices, ...(d.other?.trim() ? { other: d.other.trim() } : {}) };
    });
    return this.run(async () => {
      await this.transport.request({ type: "batch.answers", batchId: b.batchId, answers, next });
      // The next batch (or batch.none) comes as its own message.
      // The next batch may already be here (it can arrive right behind the reply): keep it.
      if (this.state.batch?.batchId === b.batchId) {
        this.set({ batch: null });
        this.saveDrafts(null);
      }
      this.notice(next ? "Submitted; getting the next batch…" : "Submitted.");
      return true;
    }, false);
  }

  /** "Question about this" (host 0002 decision 10). */
  async clarify(questionId: number, text: string): Promise<void> {
    const b = this.state.batch;
    if (!b) return;
    await this.run(async () => {
      await this.transport.request({ type: "question.clarify", batchId: b.batchId, questionId, text });
      const questions = b.questions.map((q) => (q.id === questionId ? { ...q, clarifications: [...q.clarifications, { id: -Date.now(), text, reply: null }] } : q));
      this.setBatch({ ...(this.state.batch ?? b), questions });
      this.notice(`Asked the lead about Q${questionId}; the timer waits for the reply.`);
    });
  }

  /** A free-text message to the lead (host 0002 decision 14). */
  async messageLead(text: string, questionId?: number): Promise<void> {
    await this.run(async () => {
      await this.transport.request({ type: "lead.message", text, ...(questionId ? { questionId } : {}) });
      this.notice("Message sent to the lead.");
    });
  }

  async collisionChoice(collisionId: number, choice: "mine" | "theirs" | "owner"): Promise<void> {
    await this.run(async () => {
      await this.transport.request({ type: "collision.choice", collisionId, choice });
      this.set({ collisions: this.state.collisions.filter((c) => c.collisionId !== collisionId) });
      this.notice(choice === "owner" ? "Left to the owner." : "Choice sent; waiting for the other side.");
    });
  }

  // ---- commands (client 0003) ----------------------------------------------------

  /** Whether this client has a local copy to recommend changes from. */
  get canRecommend(): boolean {
    return this.options.workspace !== undefined;
  }

  private get allowList(): AllowList {
    return this.options.allowList ?? allowlist;
  }

  private updateCommand(commandId: number, patch: Partial<CommandState>): void {
    this.set({ commands: this.state.commands.map((c) => (c.msg.commandId === commandId ? { ...c, ...patch } : c)) });
  }

  private commandOf(commandId: number): CommandState | undefined {
    return this.state.commands.find((c) => c.msg.commandId === commandId);
  }

  private commandArrived(m: CommandMsg): void {
    const host = this.options.host ?? "";
    if (!this.options.workspace) {
      void this.transport.request({ type: "command.decision", commandId: m.commandId, decision: "declined", reason: "this client can't run commands" }).catch(() => {});
      return;
    }
    const changedFrom = this.allowList.changedSinceAllowed(host, m.name, m.run) ?? undefined;
    this.set({ commands: [...this.state.commands, { msg: m, phase: "asking", lines: [], ...(changedFrom ? { changedFrom } : {}) }] });
    if (this.allowList.isAllowed(host, m.name, m.run)) {
      this.notice(`Running "${m.name}" (always allowed).`);
      void this.decideCommand(m.commandId, "always");
    }
  }

  async decideCommand(commandId: number, decision: "once" | "always" | "declined", reason?: string): Promise<void> {
    const c = this.commandOf(commandId);
    if (!c || c.phase !== "asking") return;
    try {
      await this.transport.request({ type: "command.decision", commandId, decision, ...(reason ? { reason } : {}) });
    } catch (e) {
      this.notice(`Couldn't answer command ${commandId}: ${(e as Error).message}`, "warn");
      return;
    }
    if (decision === "declined") {
      this.set({ commands: this.state.commands.filter((x) => x.msg.commandId !== commandId) });
      return this.notice(`Declined command ${commandId}.`);
    }
    if (decision === "always" && c.msg.name) this.allowList.allow(this.options.host ?? "", c.msg.name, c.msg.run);
    await this.execute(c.msg);
  }

  private async execute(m: CommandMsg): Promise<void> {
    const ws = this.options.workspace!;
    const id = m.commandId;
    let stashed: string | undefined;
    this.updateCommand(id, { phase: "preparing", lines: [`Fetching ${m.commit.slice(0, 7)} from the host…`] });
    try {
      stashed = (await ws.prepare(m.commit, `huddle: put aside before command ${id}`)).stashed;
      if (stashed) this.notice(`Your local changes were put aside: ${stashed}.`, "warn");
    } catch (e) {
      const error = (e as Error).message;
      this.updateCommand(id, { phase: "done", result: `Couldn't get the code: ${error}` });
      return this.deliver({ type: "command.result", commandId: id, exitCode: null, tail: "", skipped: [], error: `couldn't fetch: ${error}` });
    }
    this.updateCommand(id, { phase: "running", lines: [] });
    const tail: string[] = [];
    let partial = "";
    let buffer = "";
    const flush = () => {
      if (!buffer) return;
      try {
        this.transport.send({ type: "command.output", commandId: id, chunk: buffer.slice(-60_000) });
      } catch {
        // offline: the tail still goes with the result
      }
      buffer = "";
    };
    const timer = setInterval(flush, 300);
    const handle = ws.run({ run: m.run, ...(m.cwd ? { cwd: m.cwd } : {}) }, (chunk) => {
      buffer += chunk;
      const parts = (partial + chunk).split(/\r?\n/);
      partial = parts.pop() ?? "";
      tail.push(...parts);
      if (tail.length > 200) tail.splice(0, tail.length - 200);
      this.updateCommand(id, { lines: [...tail, ...(partial ? [partial] : [])].slice(-12) });
    });
    this.runs.set(id, handle);
    const r = await handle.done;
    this.runs.delete(id);
    clearInterval(timer);
    flush();
    if (partial) tail.push(partial);
    this.updateCommand(id, { phase: "sending" });
    const { files, skipped } = ws.collect(m.files, m.cwd);
    for (const f of files) {
      await this.deliver({ type: "command.file", commandId: id, path: f.path, size: f.data.length, data: f.data.toString("base64") });
    }
    await this.deliver({
      type: "command.result",
      commandId: id,
      exitCode: r.exitCode,
      tail: tail.join("\n"),
      skipped,
      ...(stashed ? { stashed } : {}),
      ...(r.error ? { error: r.error } : {}),
    });
    const summary = r.error === "cancelled" ? "Stopped." : r.error ? r.error : `Finished with exit code ${r.exitCode}.`;
    this.updateCommand(id, { phase: "done", result: `${summary}${files.length ? ` Sent ${files.length} file(s).` : ""}${skipped.length ? ` Not sent: ${skipped.map((s) => s.path).join(", ")}.` : ""}` });
  }

  /** Sends now, or keeps it until the connection is back (results must not be lost). */
  private async deliver(message: WithoutId<ClientMessage>): Promise<void> {
    try {
      await this.transport.request(message);
    } catch (e) {
      if ((e as Error).message === "not connected") this.unsent.push(message);
      else this.notice(`The host refused ${message.type}: ${(e as Error).message}`, "warn");
    }
  }

  private async flushUnsent(): Promise<void> {
    const pending = this.unsent.splice(0);
    for (const m of pending) await this.deliver(m);
  }

  async reportCommand(commandId: number, text: string): Promise<void> {
    try {
      await this.transport.request({ type: "command.report", commandId, text });
      this.notice("Report sent to the lead.");
    } catch (e) {
      this.notice(`Couldn't send the report: ${(e as Error).message}`, "warn");
    }
  }

  /** The developer stops a running command. */
  stopCommand(commandId: number): void {
    this.runs.get(commandId)?.cancel();
  }

  dismissCommand(commandId: number): void {
    this.set({ commands: this.state.commands.filter((c) => c.msg.commandId !== commandId || c.phase !== "done") });
  }

  /** Sends the local changes as a recommended code change (product decision 28). */
  async recommend(note: string): Promise<void> {
    const ws = this.options.workspace;
    if (!ws) return this.notice("This client has no local copy.", "warn");
    await this.run(async () => {
      const d = await ws.diff();
      if (!d.diff.trim()) return this.notice("There are no local changes to recommend.");
      const fullNote = d.binary.length ? `${note}\n\n(Binary files not included: ${d.binary.join(", ")})` : note;
      const binaryFree = d.binary.length ? stripBinary(d.diff) : d.diff;
      if (!binaryFree.trim()) return this.notice("Only binary files changed; they can't be recommended. Describe them to the lead instead.", "warn");
      const reply = await this.transport.request({ type: "recommendation", base: d.base, diff: binaryFree, note: fullNote });
      const ref = reply.type === "ok" ? reply.ref : undefined;
      this.notice(`Recommendation${ref ? ` ${ref}` : ""} sent; the builder will look at it.${d.binary.length ? ` Binary files left out: ${d.binary.join(", ")}.` : ""}`);
    });
  }

  async approvalDecision(approvalId: number, approve: boolean, note?: string): Promise<void> {
    await this.run(async () => {
      try {
        await this.transport.request({ type: "approval.decision", approvalId, approve, ...(note ? { note } : {}) });
        this.notice(approve ? "Approved." : "Declined.");
      } finally {
        // Gone either way: decided now, or already decided/lost on the host.
        this.set({ approvals: this.state.approvals.filter((a) => a.approvalId !== approvalId) });
      }
    });
  }

  async collisionDecide(collisionId: number, decision: { answerId: number } | { text: string }): Promise<void> {
    await this.run(async () => {
      await this.transport.request({ type: "collision.decide", collisionId, ...decision });
      this.set({ collisions: this.state.collisions.filter((c) => c.collisionId !== collisionId) });
    });
  }

  /** Owner (and status) commands typed on the owner screen; returns lines to show. */
  async command(line: string): Promise<string[]> {
    const words = line.trim().split(/\s+/).filter(Boolean);
    const [cmd = "", ...rest] = words;
    const req = async (m: WithoutId<ClientMessage>) => {
      try {
        return await this.transport.request(m);
      } catch (e) {
        return { error: (e as Error).message };
      }
    };
    const out = (r: HostMessage | { error: string }, f: (m: HostMessage) => string[]): string[] => ("error" in r ? [`Couldn't: ${r.error}`] : f(r));
    switch (cmd.toLowerCase()) {
      case "":
        return [];
      case "help":
        return OWNER_HELP.split("\n");
      case "status": {
        const s = this.state.status;
        return [s ? `host ${s.state}${s.reason ? ` (${s.reason})` : ""} | online: ${s.online.map((d) => d.name).join(", ")}` : "Not connected."];
      }
      case "invite": {
        const forIdx = rest.indexOf("--for");
        const m: WithoutId<ClientMessage> =
          forIdx >= 0
            ? { type: "invite.create", forDeveloper: rest[forIdx + 1] ?? "" }
            : { type: "invite.create", name: rest.filter((w) => w !== "--owner").join(" "), role: rest.includes("--owner") ? "owner" : "developer" };
        return out(await req(m), (r) =>
          r.type === "invite.code"
            ? [`Invite code for ${r.developer}${r.newDevice ? " (new device)" : ""}: ${r.code}`, `Single use; expires ${new Date(r.expiresAt).toLocaleString()}.`, `They run: huddle join <this host's Tailscale address> ${r.code}`]
            : [],
        );
      }
      case "revoke":
        return out(await req({ type: "developer.revoke", developer: rest.join(" ") }), () => [`${rest.join(" ")} is revoked.`]);
      case "developers":
        return out(await req({ type: "developers.list" }), (r) =>
          r.type === "developers" ? r.developers.map((d) => `${d.name}  ${d.role}  ${d.revoked ? "revoked" : d.online ? "online" : d.lastSeenAt ? `last seen ${new Date(d.lastSeenAt).toLocaleString()}` : "never connected"}`) : [],
        );
      case "queue":
        return out(await req({ type: "queue.list" }), (r) =>
          r.type === "queue"
            ? r.questions.length
              ? r.questions.map((q) => {
                  const who = q.assignedTo ? `with ${q.assignedTo}` : q.target ? `kept for ${q.target}` : q.heldOn.length ? `held on ${q.heldOn.map((h) => `Q${h}`).join(", ")}` : "waiting";
                  return `Q${q.id}  ${q.state.padEnd(8)} ${who.padEnd(18)} since ${new Date(q.waitingSince).toLocaleTimeString()}  ${q.topic}: ${short(q.text, 60)}`;
                })
              : ["No open questions."]
            : [],
        );
      case "handon": {
        const id = Number((rest[0] ?? "").replace(/^q/i, ""));
        if (!id) return ["Usage: handon <question id> [name]"];
        const to = rest.slice(1).join(" ");
        return out(await req({ type: "question.handOn", questionId: id, ...(to ? { to } : {}) }), () => [`Q${id} handed on${to ? ` to ${to}` : " (back to routing)"}.`]);
      }
      case "activity":
        return out(await req({ type: "activity.list", limit: Number(rest[0]) || 20 }), (r) =>
          r.type === "activity" ? r.entries.reverse().map((e) => `${new Date(e.at).toLocaleTimeString()}  ${e.kind.padEnd(16)} ${e.developer ?? ""}${e.questionId ? ` Q${e.questionId}` : ""}  ${short(e.text, 70)}`) : [],
        );
      default:
        return [`Unknown command "${cmd}". Type help.`];
    }
  }

  private async run<T>(f: () => Promise<T>, fallback?: T): Promise<T> {
    this.set({ busy: true });
    try {
      return await f();
    } catch (e) {
      this.notice(`Couldn't: ${(e as Error).message}`, "warn");
      return fallback as T;
    } finally {
      this.set({ busy: false });
    }
  }

  // ---- drafts on disk -----------------------------------------------------------

  private loadDrafts(): { batchId: number; drafts: Record<number, Draft> } | null {
    if (!this.draftFile || !existsSync(this.draftFile)) return null;
    try {
      return JSON.parse(readFileSync(this.draftFile, "utf8"));
    } catch {
      return null;
    }
  }

  private saveDrafts(batch: BatchState | null): void {
    if (!this.draftFile) return;
    try {
      mkdirSync(join(this.draftFile, ".."), { recursive: true });
      writeFileSync(this.draftFile, JSON.stringify(batch ? { batchId: batch.batchId, drafts: batch.drafts } : null), { mode: 0o600 });
    } catch {
      // drafts are a convenience; never fail on them
    }
  }
}

export const OWNER_HELP = `invite <name> [--owner]   an invite code for a new developer
invite --for <name>       an invite code for a developer's new device
revoke <name>             cut a developer off
developers                list developers
queue                     open questions: who has them, since when, held on what
handon <id> [name]        hand a question on: to someone, or back to routing
activity [n]              the last n activity entries
status                    host state and who is online`;

function short(s: string, n = 50): string {
  const one = s.replace(/\s+/g, " ");
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
}


/** Drops the parts of a diff for binary files. */
function stripBinary(diff: string): string {
  return diff
    .split(/(?=^diff --git )/m)
    .filter((part) => !/^Binary files .* differ$|^GIT binary patch$/m.test(part))
    .join("");
}
