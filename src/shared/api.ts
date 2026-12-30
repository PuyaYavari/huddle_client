// The narrow bridge between the app's window and its main process (client 0004 "Design"): the
// window gets snapshots of the state and may call only these actions. Types only, no code, so
// both the Node side and the browser side can import it.
import type { ClientMessage, HostMessage, WithoutId } from "@huddle/protocol";
import type { Draft, SessionState } from "../core/session.js";
import type { ToolCheck } from "../core/requires.js";

export interface Settings {
  startWithWindows: boolean;
  /** The look (client 0004 decision 15): follow Windows, or always light or dark. */
  theme: "system" | "light" | "dark";
}

export interface UpdateProgress {
  state: "idle" | "downloading" | "ready" | "error";
  percent?: number;
  error?: string;
}

/** The copy of the codebase on this computer (client 0004 decisions 16-18). */
export interface CopyState {
  /** none: no folder yet; cloning: getting the code; local: the host's computer, the codebase itself. */
  state: "none" | "cloning" | "ready" | "error" | "local";
  /** git's stage while cloning, e.g. "Receiving objects", with its percent. */
  stage?: string;
  percent?: number;
  error?: string;
}

/** Everything the window shows. */
export interface Snapshot {
  /** setup: no host joined yet (or leaving one); folder: joined, the place for the copy is asked; client: connected or connecting. */
  phase: "setup" | "folder" | "client";
  appVersion: string;
  /** The joined host (ws://...), the folder of the copy of the codebase (the codebase itself on the host's computer). */
  host: string | null;
  folder: string | null;
  copy: CopyState;
  session: SessionState | null;
  settings: Settings;
  update: UpdateProgress;
  /** Results of the last check of what the codebase needs (null until checked). */
  checks: ToolCheck[] | null;
  /** A problem shown on the setup screen (refused invite, bad address...). */
  setupError: string | null;
}

/** What setup understood from a pasted invite message, or the fields typed. */
export interface JoinRequest {
  host: string;
  code: string;
}

export type OwnerRequest = WithoutId<
  Extract<ClientMessage, { type: "invite.create" | "developer.revoke" | "developers.list" | "queue.list" | "question.handOn" | "activity.list" | "jobs.list" | "job.cancel" | "plan.history" | "questions.byFeature" }>
>;

export interface HuddleApi {
  snapshot(): Promise<Snapshot>;
  onSnapshot(listener: (s: Snapshot) => void): () => void;

  // setup and settings (decisions 7, 8)
  parseInvite(text: string): Promise<{ host: string; code: string } | null>;
  /** Where copies go by default: Documents\Huddle. */
  defaultPlace(): Promise<string>;
  pickFolder(current: string): Promise<string | null>;
  /** The copy's folder in a place (<place>\<codebase>) and why it can't be used, if so. */
  checkPlace(place: string): Promise<{ folder: string; error: string | null }>;
  join(request: JoinRequest): Promise<void>;
  /** After joining: puts the copy in <place>\<codebase> and gets the code at once; returns an error or null. */
  chooseFolder(place: string): Promise<string | null>;
  /** Tries getting the code again after a failed clone. */
  retryCopy(): Promise<void>;
  runChecks(): Promise<void>;
  setSettings(settings: Partial<Settings>): Promise<void>;
  /** Moves the copy to <place>\<codebase> and gets the code there at once. */
  moveFolder(place: string): Promise<string | null>;
  leaveHost(): Promise<void>;
  openFolder(): Promise<void>;

  // questions (decision 1)
  requestBatch(): Promise<void>;
  setDraft(questionId: number, draft: Draft): Promise<void>;
  submit(next: boolean): Promise<boolean>;
  stopBatch(): Promise<boolean>;
  clarify(questionId: number, text: string): Promise<void>;
  collisionChoice(collisionId: number, choice: "mine" | "theirs" | "owner"): Promise<void>;
  collisionDecide(collisionId: number, decision: { answerId: number } | { text: string }): Promise<void>;

  // messages (decision 5)
  messageLead(text: string): Promise<void>;

  // commands (decision 3)
  decideCommand(commandId: number, decision: "once" | "always" | "declined", reason?: string): Promise<void>;
  reportCommand(commandId: number, text: string): Promise<void>;
  stopCommand(commandId: number): Promise<void>;

  // changes (decision 4)
  recommend(note: string): Promise<void>;

  // owner (decision 6)
  approvalDecision(approvalId: number, approve: boolean, note?: string): Promise<void>;
  ownerRequest(message: OwnerRequest): Promise<HostMessage | { error: string }>;

  // progress and planning (client 0005)
  refreshOverview(): Promise<void>;
  planningVisible(visible: boolean): Promise<void>;
  openTopic(topicId: number): Promise<void>;
  startTopic(spec: { subject?: string; feature?: string }): Promise<void>;
  sendTopic(text: string): Promise<void>;
  applyProposal(proposalId: number): Promise<void>;
  rejectProposal(proposalId: number, reason?: string): Promise<void>;
  reorderPlan(keys: string[]): Promise<void>;

  // updates (decision 9)
  downloadUpdate(): Promise<void>;
  installUpdate(): Promise<void>;

  copyText(text: string): Promise<void>;
}

/** The IPC channel names; the preload maps each HuddleApi method to one. */
export const CHANNEL = {
  snapshot: "huddle:snapshot",
  pushed: "huddle:pushed",
  call: "huddle:call",
} as const;

/** The methods the window may call through CHANNEL.call (everything but the snapshot listener). */
export const CALLS = [
  "snapshot",
  "parseInvite",
  "defaultPlace",
  "pickFolder",
  "checkPlace",
  "join",
  "chooseFolder",
  "retryCopy",
  "runChecks",
  "setSettings",
  "moveFolder",
  "leaveHost",
  "openFolder",
  "requestBatch",
  "setDraft",
  "submit",
  "stopBatch",
  "clarify",
  "collisionChoice",
  "collisionDecide",
  "messageLead",
  "decideCommand",
  "reportCommand",
  "stopCommand",
  "recommend",
  "approvalDecision",
  "ownerRequest",
  "refreshOverview",
  "planningVisible",
  "openTopic",
  "startTopic",
  "sendTopic",
  "applyProposal",
  "rejectProposal",
  "reorderPlan",
  "downloadUpdate",
  "installUpdate",
  "copyText",
] as const satisfies readonly Exclude<keyof HuddleApi, "onSnapshot">[];
export type CallName = (typeof CALLS)[number];
