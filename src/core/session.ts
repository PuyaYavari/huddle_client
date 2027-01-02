// The client's state for the screens (client 0002): host status, the waiting count, the
// batch being answered with its drafts (kept on disk, so a reconnect or restart restores
// them, host 0001 decision 8), collisions, the lead's replies and notices. No UI code here.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AgentStatus, AnswerInput, GithubChoice, HistoryEntry, HostMessage, QuestionView, Role, WaitingForPc, WithoutId, ClientMessage } from "@huddle/protocol";
import * as allowlist from "./allowlist.js";
import { configDir } from "./config.js";
import { draftComplete, type Draft } from "./drafts.js";
import { describeMissing, type ToolCheck } from "./requires.js";
export { describeDraft, draftComplete, type Draft } from "./drafts.js";
import type { RunHandle, Workspace } from "./workspace.js";

export type StatusBody = {
  state: "running" | "paused" | "shutting_down" | "stopping";
  reason?: string;
  online: { name: string; role: Role; device?: "pc" | "phone" }[];
  /** What waits for this person's PC (host 0008 decision 6). */
  waitingForPc?: WaitingForPc[];
  /** The project's agents at work (host 0009, client 0008). */
  agents?: AgentStatus[];
};
export type CollisionMsg = Extract<HostMessage, { type: "collision" }>;
export type ApprovalMsg = Extract<HostMessage, { type: "approval" }>;
export type CommandMsg = Extract<HostMessage, { type: "command" }>;
export type OverviewMsg = Extract<HostMessage, { type: "overview" }>;
export type SetupState = Extract<HostMessage, { type: "setup" }>["setup"];
export type TopicView = Extract<HostMessage, { type: "topics" }>["topics"][number];
export type TopicFull = Omit<Extract<HostMessage, { type: "topic" }>, "type" | "id" | "replyTo">;

/** Progress and Planning (client 0005): the overview, what changed lately, the owner's topics. */
export interface PlanningState {
  topics: TopicView[];
  /** The topic shown in Planning. */
  open: TopicFull | null;
  leadWorking: boolean;
  /** Per topic: new lead messages and proposals not seen yet (decision 5). */
  unread: Record<number, number>;
}

/** How long a changed feature stays highlighted (product 0003 decision 9). */
export const HIGHLIGHT_MS = 8000;

/** A command from the host and how far it got (client 0003). */
export interface CommandState {
  msg: CommandMsg;
  phase: "asking" | "preparing" | "running" | "sending" | "done";
  /** The last lines of output, for the screen. */
  lines: string[];
  /** The whole output for the app's Commands section (capped at OUTPUT_LINES lines; client 0004 decision 3). */
  output: string[];
  /** What the codebase needs that this machine lacks, checked when the command arrives (client 0004 decision 12). */
  missing?: string[];
  receivedAt: string;
  finishedAt?: string;
  exitCode?: number | null;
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

/** A recommended change this client sent, with its outcome when it comes (client 0004 decision 4). */
export interface RecommendationRecord {
  id: number | null;
  note: string;
  sentAt: string;
  outcome?: { accepted: boolean; reason: string; commit?: string };
}

export const OUTPUT_LINES = 5000;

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
  /** The codebase's name, from the welcome (host 0005). */
  codebase: string | null;
  /** What the codebase's commands need, from the welcome (client 0004 decision 12). */
  requires: Record<string, string>;
  /** A newer app the host offers, and whether it's required (protocol major differs; client 0004 decision 9). */
  update: { version: string | null; required: boolean };
  /** The conversation with the lead (client 0004 decisions 5, 10). */
  history: HistoryEntry[];
  /** Recommended changes sent from this machine. */
  recommendations: RecommendationRecord[];
  /** The feature overview and plan order (client 0005); null until loaded or with an older host. */
  overview: Omit<OverviewMsg, "type" | "id" | "replyTo"> | null;
  /** Keys changed lately, highlighted for a while; "order" when the plan order changed. */
  highlight: string[];
  planning: PlanningState;
  /** The new project's setup, once its screen asked for it (client 0009). */
  setup: SetupState | null;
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
  /** This app's version, to compare with the one the host offers. */
  appVersion?: string;
  /** Checks what a command needs (client 0004 decision 12); without it nothing is checked. */
  checkRequires?: (requires: Record<string, string>) => Promise<ToolCheck[]>;
  /** Where the recommendations sent from here are remembered; null keeps them in memory. */
  recommendationsFile?: string | null;
}

/** Whether version a ("1.2.3") is newer than b. */
export function newerVersion(a: string, b: string): boolean {
  const x = a.split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
  const y = b.split(/[.-]/).map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

/** An unsent draft, with what was asked when it was made (null: saved by an app up to 0.7.0). */
interface KeptDraft {
  draft: Draft;
  as: string | null;
  batchId: number;
}

const MAX_KEPT_DRAFTS = 100;

/** What a draft answers: if any of this changes, the draft no longer fits. */
const asked = (q: QuestionView) => JSON.stringify([q.text, q.options, q.multiSelect]);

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
    codebase: null,
    requires: {},
    update: { version: null, required: false },
    history: [],
    recommendations: [],
    overview: null,
    highlight: [],
    planning: { topics: [], open: null, leadWorking: false, unread: {} },
    setup: null,
  };
  private planningVisible = false;
  /** Unsent drafts by question, oldest first; they outlive their batch (client 0002 decision 5). */
  private readonly kept: Map<number, KeptDraft>;
  private highlightTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();

  private readonly runs = new Map<number, RunHandle>();
  /** Results waiting for the connection to come back. */
  private unsent: WithoutId<ClientMessage>[] = [];

  constructor(
    private readonly transport: Transport,
    /** Where drafts are kept, per host; null keeps them in memory only. */
    private readonly draftFile: string | null = null,
    private readonly options: SessionOptions = {},
  ) {
    this.state = { ...this.state, recommendations: this.loadRecommendations() };
    this.kept = this.loadDrafts();
  }

  /** The copy to run commands in, once known: after the folder is picked, or the codebase itself on the host's computer (client 0004 decisions 16, 18). */
  setWorkspace(workspace: Workspace | undefined): void {
    this.options.workspace = workspace;
    this.set({});
  }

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
    this.set({
      connection: "connected",
      me: w.developer,
      status: w.status,
      retryInMs: undefined,
      codebase: w.codebase ?? null,
      requires: w.requires ?? {},
      update: { version: this.offered(w.app?.version), required: false },
    });
    void this.flushUnsent();
    void this.refreshHistory();
    void this.refreshOverview();
    if (w.developer.role === "owner") void this.loadTopics();
    if (this.state.setup && this.state.setup.state !== "done") void this.loadSetup(); // back after a break: what was missed
  }

  // ---- progress and planning (client 0005) -------------------------------------------

  /** Loads the overview; `changed` keys are highlighted for a while (product 0003 decision 9). */
  async refreshOverview(changed: string[] = []): Promise<void> {
    try {
      const r = await this.transport.request({ type: "overview.get" });
      if (r.type !== "overview") return;
      const { features, order, building } = r;
      this.set({ overview: { features, order, building } });
      if (changed.length) {
        this.set({ highlight: [...new Set([...this.state.highlight, ...changed])] });
        if (this.highlightTimer) clearTimeout(this.highlightTimer);
        this.highlightTimer = setTimeout(() => this.set({ highlight: [] }), HIGHLIGHT_MS);
      }
    } catch {
      // an older host without Progress: the sections stay empty
    }
  }

  private setPlanning(patch: Partial<PlanningState>): void {
    this.set({ planning: { ...this.state.planning, ...patch } });
  }

  async loadTopics(): Promise<void> {
    try {
      const r = await this.transport.request({ type: "planning.topics" });
      if (r.type === "topics") this.setPlanning({ topics: r.topics });
    } catch {
      // an older host
    }
  }

  /** The app shows Planning (or not): what arrives while it's hidden counts as unread. */
  setPlanningVisible(visible: boolean): void {
    this.planningVisible = visible;
    const open = this.state.planning.open?.topic.id;
    if (visible && open !== undefined && this.state.planning.unread[open]) this.markRead(open);
  }

  private markRead(topicId: number): void {
    const unread = { ...this.state.planning.unread };
    delete unread[topicId];
    this.setPlanning({ unread });
  }

  private bumpUnread(topicId: number): void {
    if (this.planningVisible && this.state.planning.open?.topic.id === topicId) return;
    this.setPlanning({ unread: { ...this.state.planning.unread, [topicId]: (this.state.planning.unread[topicId] ?? 0) + 1 } });
  }

  private upsertTopic(t: TopicView): void {
    const others = this.state.planning.topics.filter((x) => x.id !== t.id);
    this.setPlanning({ topics: [t, ...others].sort((a, b) => b.lastAt.localeCompare(a.lastAt)) });
  }

  private showTopic(r: HostMessage): void {
    if (r.type !== "topic") throw new Error(r.type === "error" ? r.message : `unexpected ${r.type}`);
    const { topic, messages, proposals, leadWorking } = r;
    this.setPlanning({ open: { topic, messages, proposals, leadWorking }, leadWorking });
    this.upsertTopic(topic);
    this.markRead(topic.id);
  }

  async openTopic(topicId: number): Promise<void> {
    await this.run(async () => this.showTopic(await this.transport.request({ type: "planning.topic", topicId })));
  }

  /** Starts a topic with a subject, or opens a feature's topic (host 0006 decision 14). */
  async startTopic(spec: { subject?: string; feature?: string }): Promise<void> {
    await this.run(async () => this.showTopic(await this.transport.request({ type: "planning.open", ...spec })));
  }

  async sendTopic(text: string): Promise<void> {
    const open = this.state.planning.open;
    if (!open) return;
    await this.run(async () => {
      await this.transport.request({ type: "planning.send", topicId: open.topic.id, text });
    });
  }

  // ---- setting up a new project (client 0009) ------------------------------------------

  async loadSetup(): Promise<void> {
    await this.run(async () => {
      const r = await this.transport.request({ type: "setup.get" });
      if (r.type !== "setup") throw new Error(r.type === "error" ? r.message : `unexpected ${r.type}`);
      this.set({ setup: r.setup });
      this.showTopic(await this.transport.request({ type: "planning.topic", topicId: r.setup.topicId }));
    });
  }

  async showSetup(): Promise<void> {
    await this.run(async () => {
      await this.transport.request({ type: "setup.show" });
    });
  }

  async confirmSetup(cardId: number, folders: Record<string, string>, github: GithubChoice | null): Promise<string | null> {
    try {
      const r = await this.transport.request({ type: "setup.confirm", cardId, ...(Object.keys(folders).length ? { folders } : {}), github });
      return r.type === "error" ? r.message : null;
    } catch (e) {
      return (e as Error).message;
    }
  }

  async applyProposal(proposalId: number): Promise<void> {
    await this.run(async () => {
      await this.transport.request({ type: "proposal.apply", proposalId });
    });
  }

  async rejectProposal(proposalId: number, reason?: string): Promise<void> {
    await this.run(async () => {
      await this.transport.request({ type: "proposal.reject", proposalId, ...(reason ? { reason } : {}) });
    });
  }

  /** The owner dragged the plan into a new order (product 0003 decision 7). */
  async reorder(keys: string[]): Promise<void> {
    const before = this.state.overview;
    if (before) this.set({ overview: { ...before, order: keys } });
    await this.run(async () => {
      try {
        await this.transport.request({ type: "plan.reorder", keys });
      } catch (e) {
        if (before) this.set({ overview: before });
        throw e;
      }
    });
  }

  async requestOverviewRefresh(): Promise<void> {
    await this.run(async () => {
      await this.transport.request({ type: "overview.refresh" });
      this.notice("Asked the lead to refresh the overview.");
    });
  }

  /** The offered version if it's newer than this app, else null. */
  private offered(version: string | undefined): string | null {
    return version && this.options.appVersion && newerVersion(version, this.options.appVersion) ? version : null;
  }

  /** The host refused because this app is too old: only the update is left (client 0004 decision 9). */
  mustUpdate(): void {
    this.set({ update: { ...this.state.update, required: true } });
  }

  /** Loads the conversation with the lead from the host (client 0004 decision 10). */
  async refreshHistory(): Promise<void> {
    try {
      const r = await this.transport.request({ type: "messages.history" });
      if (r.type === "messages") this.set({ history: r.entries });
    } catch {
      // an older host, or offline: the notices still show replies
    }
  }

  disconnected(retryInMs: number): void {
    // Host off means work stops (product decision 15); the batch and drafts stay.
    this.set({ connection: "offline", retryInMs, status: null });
  }

  refused(message: string): void {
    this.set({ connection: "refused", refusedMessage: message });
  }

  /** Forgets the commands that finished (the Commands section's history keeps the last ones). */
  clearFinishedCommands(keep = 20): void {
    const done = this.state.commands.filter((c) => c.phase === "done");
    const drop = new Set(done.slice(0, Math.max(0, done.length - keep)).map((c) => c.msg.commandId));
    if (drop.size) this.set({ commands: this.state.commands.filter((c) => !drop.has(c.msg.commandId)) });
  }

  /** Every message from the host that isn't a reply to a request. */
  handle(m: HostMessage): void {
    switch (m.type) {
      case "status":
        return this.set({ status: { state: m.state, reason: m.reason, online: m.online, ...(m.waitingForPc ? { waitingForPc: m.waitingForPc } : {}), ...(m.agents?.length ? { agents: m.agents } : {}) } });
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
          this.saveDrafts();
        } else this.setBatch({ ...b, questions });
        return;
      }
      case "batch.updated": {
        const b = this.state.batch;
        if (!b || b.batchId !== m.batchId) return;
        const old = b.questions.find((q) => q.id === m.question.id);
        const drafts = { ...b.drafts };
        // New options make old choices meaningless: the question needs answering again.
        if (old && JSON.stringify(old.options) !== JSON.stringify(m.question.options)) delete drafts[m.question.id];
        const latest = m.question.clarifications.at(-1);
        if (latest?.reply) {
          this.notice(`The lead replied about Q${m.question.id}: ${latest.reply}`, "lead");
          void this.refreshHistory();
        }
        this.setBatch({ ...b, drafts, questions: b.questions.map((q) => (q.id === m.question.id ? m.question : q)) });
        return;
      }
      case "clarification.reply":
        void this.refreshHistory();
        return this.notice(`The lead replied about Q${m.questionId} ("${short(m.text)}"): ${m.reply}`, "lead");
      case "lead.reply":
        void this.refreshHistory();
        return this.notice(`The lead replied to "${short(m.message)}": ${m.reply}`, "lead");
      case "app.available": {
        const version = this.offered(m.version);
        if (version) this.notice(`Huddle ${version} is available.`);
        return this.set({ update: { ...this.state.update, version } });
      }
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
        this.recordOutcome(m.recommendationId, { accepted: m.accepted, reason: m.reason, ...(m.commit ? { commit: m.commit } : {}) });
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
      case "overview.changed":
        void this.refreshOverview([...m.keys, ...(m.order ? ["order"] : [])]);
        return;
      case "planning.message": {
        this.upsertTopic(m.topic);
        const open = this.state.planning.open;
        if (open && open.topic.id === m.topic.id && !open.messages.some((x) => x.id === m.message.id))
          this.setPlanning({ open: { ...open, topic: m.topic, messages: [...open.messages, m.message] } });
        if (m.message.from === "lead") this.bumpUnread(m.topic.id);
        return;
      }
      case "proposal.changed": {
        const open = this.state.planning.open;
        if (open && open.topic.id === m.proposal.topicId) {
          const known = open.proposals.some((p) => p.id === m.proposal.id);
          this.setPlanning({ open: { ...open, proposals: known ? open.proposals.map((p) => (p.id === m.proposal.id ? m.proposal : p)) : [...open.proposals, m.proposal] } });
        }
        if (m.proposal.state === "open") this.bumpUnread(m.proposal.topicId);
        void this.loadTopics();
        return;
      }
      case "setup.changed":
        return this.set({ setup: m.setup });
      case "planning.lead": {
        const open = this.state.planning.open;
        return this.setPlanning({ leadWorking: m.working, ...(open ? { open: { ...open, leadWorking: m.working } } : {}) });
      }
    }
  }

  private receiveBatch(m: Extract<HostMessage, { type: "batch" }>): void {
    // Nothing is chosen for the developer (client 0004 decision 13): only drafts they made are kept,
    // also when the question comes back in another batch, unless it was changed (client 0002 decision 5).
    const drafts: Record<number, Draft> = {};
    for (const q of m.questions) {
      const k = this.kept.get(q.id);
      if (k && (k.as === asked(q) || (k.as === null && k.batchId === m.batchId))) drafts[q.id] = k.draft;
    }
    this.setBatch({ batchId: m.batchId, questions: m.questions, drafts });
  }

  private setBatch(batch: BatchState): void {
    for (const q of batch.questions) {
      const draft = batch.drafts[q.id];
      this.kept.delete(q.id); // re-added last: the oldest go first when there are too many
      if (draft) this.kept.set(q.id, { draft, as: asked(q), batchId: batch.batchId });
    }
    this.set({ batch });
    this.saveDrafts();
  }

  /** Sends the batch's answers. Sent ones are forgotten first: a skipped question may come back before the reply does. */
  private async sendAnswers(b: BatchState, answers: AnswerInput[], more: { next: boolean; stop?: true }): Promise<void> {
    for (const a of answers) this.kept.delete(a.questionId);
    try {
      await this.transport.request({ type: "batch.answers", batchId: b.batchId, answers, ...more });
    } catch (e) {
      if (this.state.batch?.batchId === b.batchId) this.setBatch(this.state.batch);
      throw e;
    }
    // The next batch may already be here (it can arrive right behind the reply): keep it.
    if (this.state.batch?.batchId === b.batchId) this.set({ batch: null });
    this.saveDrafts();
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
    const answers: AnswerInput[] = b.questions.map((q) => toInput(q.id, b.drafts[q.id]!));
    return this.run(async () => {
      // The next batch (or batch.none) comes as its own message.
      await this.sendAnswers(b, answers, { next });
      this.notice(next ? "Submitted; getting the next batch…" : "Submitted.");
      return true;
    }, false);
  }

  /**
   * "Stop here" (client 0004 decision 14): sends what's answered so far; the host gives the rest
   * back to the available questions, for later or for someone else.
   */
  async stopBatch(): Promise<boolean> {
    const b = this.state.batch;
    if (!b) return false;
    const answers = b.questions.filter((q) => draftComplete(q, b.drafts[q.id])).map((q) => toInput(q.id, b.drafts[q.id]!));
    return this.run(async () => {
      await this.sendAnswers(b, answers, { next: false, stop: true });
      const back = b.questions.length - answers.length;
      this.notice(`Stopped: ${answers.length} sent${back ? `, ${back} given back for later or for someone else` : ""}.`);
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
      void this.refreshHistory();
    });
  }

  /** A free-text message to the lead (host 0002 decision 14). */
  async messageLead(text: string, questionId?: number): Promise<void> {
    await this.run(async () => {
      await this.transport.request({ type: "lead.message", text, ...(questionId ? { questionId } : {}) });
      this.notice("Message sent to the lead.");
      void this.refreshHistory();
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
      void this.transport.request({ type: "command.decision", commandId: m.commandId, decision: "declined", reason: "there's no copy of the code on this computer yet" }).catch(() => {});
      return;
    }
    const changedFrom = this.allowList.changedSinceAllowed(host, m.name, m.run) ?? undefined;
    this.clearFinishedCommands();
    this.set({
      commands: [...this.state.commands, { msg: m, phase: "asking", lines: [], output: [], receivedAt: new Date().toISOString(), ...(changedFrom ? { changedFrom } : {}) }],
    });
    void this.checkThenMaybeRun(m, host);
  }

  /** Checks what the command needs first; an always-allowed command only runs by itself when nothing is missing. */
  private async checkThenMaybeRun(m: CommandMsg, host: string): Promise<void> {
    let missing: string[] = [];
    if (m.requires && this.options.checkRequires) {
      try {
        missing = describeMissing(await this.options.checkRequires(m.requires));
      } catch {
        missing = [];
      }
      if (missing.length) this.updateCommand(m.commandId, { missing });
    }
    if (this.allowList.isAllowed(host, m.name, m.run)) {
      if (missing.length) return this.notice(`"${m.name}" is always allowed, but this machine is missing: ${missing.join(" ")} Run it anyway or decline.`, "warn");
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
      const c = this.commandOf(id);
      const output = [...(c?.output ?? []), ...parts];
      if (output.length > OUTPUT_LINES) output.splice(0, output.length - OUTPUT_LINES);
      this.updateCommand(id, { lines: [...tail, ...(partial ? [partial] : [])].slice(-12), output });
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
    const done = this.commandOf(id);
    this.updateCommand(id, {
      ...(partial && done ? { output: [...done.output, partial].slice(-OUTPUT_LINES) } : {}),
      finishedAt: new Date().toISOString(),
      exitCode: r.exitCode,
    });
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
      this.setRecommendations([...this.state.recommendations, { id: ref ?? null, note, sentAt: new Date().toISOString() }]);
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

  /** Owner requests from the app's Owner section (client 0004 decision 6): the reply, or an error. */
  async ownerRequest(message: WithoutId<ClientMessage>): Promise<HostMessage | { error: string }> {
    const allowed = ["invite.create", "developer.revoke", "developers.list", "queue.list", "question.handOn", "activity.list", "jobs.list", "job.cancel", "plan.history", "questions.byFeature", "agents.get"];
    if (!allowed.includes(message.type)) return { error: `not an owner request: ${message.type}` };
    try {
      return await this.transport.request(message);
    } catch (e) {
      return { error: (e as Error).message };
    }
  }

  // ---- recommendations sent from here (client 0004 decision 4) -----------------------

  private recordOutcome(id: number, outcome: NonNullable<RecommendationRecord["outcome"]>): void {
    const list = this.state.recommendations;
    const known = list.some((r) => r.id === id);
    this.setRecommendations(known ? list.map((r) => (r.id === id ? { ...r, outcome } : r)) : [...list, { id, note: "(sent earlier)", sentAt: new Date().toISOString(), outcome }]);
  }

  private setRecommendations(recommendations: RecommendationRecord[]): void {
    this.set({ recommendations });
    const file = this.options.recommendationsFile;
    if (!file) return;
    try {
      mkdirSync(join(file, ".."), { recursive: true });
      writeFileSync(file, JSON.stringify(recommendations.slice(-100), null, 2), { mode: 0o600 });
    } catch {
      // a convenience; never fail on it
    }
  }

  private loadRecommendations(): RecommendationRecord[] {
    const file = this.options.recommendationsFile;
    if (!file || !existsSync(file)) return [];
    try {
      return JSON.parse(readFileSync(file, "utf8")) as RecommendationRecord[];
    } catch {
      return [];
    }
  }

  static recommendationsFileFor(address: string): string {
    return join(configDir(), "recommendations", `${address.replace(/[^a-z0-9]+/gi, "_")}.json`);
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

  private loadDrafts(): Map<number, KeptDraft> {
    if (!this.draftFile || !existsSync(this.draftFile)) return new Map();
    try {
      const f = JSON.parse(readFileSync(this.draftFile, "utf8")) as { batchId: number; drafts: Record<string, Draft>; kept?: [number, KeptDraft][] } | null;
      // Up to 0.7.0 only the open batch's drafts were saved, without what was asked.
      return new Map(f?.kept ?? Object.entries(f?.drafts ?? {}).map(([id, draft]) => [Number(id), { draft, as: null, batchId: f!.batchId }]));
    } catch {
      return new Map();
    }
  }

  /** `drafts` are the open batch's (the project switcher's dot); `kept` also has those of batches taken back. */
  private saveDrafts(): void {
    for (const id of [...this.kept.keys()].slice(0, -MAX_KEPT_DRAFTS)) this.kept.delete(id);
    if (!this.draftFile) return;
    const batch = this.state.batch;
    try {
      mkdirSync(join(this.draftFile, ".."), { recursive: true });
      writeFileSync(this.draftFile, JSON.stringify({ batchId: batch?.batchId ?? null, drafts: batch?.drafts ?? {}, kept: [...this.kept] }), { mode: 0o600 });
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

/** A finished draft as the host takes it. */
function toInput(questionId: number, d: Draft): AnswerInput {
  if (d.kind === "skip") return { kind: "skip", questionId, reason: d.reason.trim() };
  if (d.kind === "pass") return { kind: "pass", questionId, ...(d.reason?.trim() ? { reason: d.reason.trim() } : {}) };
  return { kind: "answer", questionId, choices: d.choices, ...(d.other?.trim() ? { other: d.other.trim() } : {}) };
}
