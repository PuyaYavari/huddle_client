// The narrow bridge between the app's window and its main process (client 0004 "Design"): the
// window gets snapshots of the state and may call only these actions. Types only, no code, so
// both the Node side and the browser side can import it.
import type { ClientMessage, DeviceInfo, GithubChoice, HostMessage, HubClientMessage, HubMessage, HubView, PhonesSetup, ProjectCard, WithoutId } from "@huddle/protocol";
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

/** The hub the app is signed in to (client 0006). */
export interface HubState {
  /** ws://host:port/ws */
  address: string;
  connection: "connecting" | "connected" | "offline" | "refused";
  retryInMs?: number;
  /** Why the hub closed this connection for good (e.g. signed in from another window). */
  refusedMessage?: string;
  person: { id: number; name: string; hubOwner: boolean } | null;
  /** The projects this person may open, with their state and what waits for them (decision 10). */
  projects: ProjectCard[];
  /** Projects with unsent drafts: a dot in the switcher (decision 3). */
  drafts: string[];
  /** The hub owner's view (decision 1); null for everyone else. */
  view: HubView | null;
  /** The app runs on the hub's own computer, so it can browse the hub's folders (client 0009 decision 10). */
  local?: boolean;
  /** The project open now, if any. */
  current: string | null;
  /** A short note for the picker, e.g. "You no longer have access to Beta." */
  notice: string | null;
  /** A newer desktop app the hub serves, if any. */
  newApp: string | null;
  /** Signed in on the person's other device, which has the connection now (hub 0002 decision 5): "Use here" takes it back. */
  elsewhere?: "pc" | "phone";
  /** While `elsewhere`: what waits for this PC, per project (client 0007 decision 8). */
  pcWaiting?: { projectId: string; name: string; count: number }[];
  /** This person's PC and phone sign-ins (hub 0002). */
  devices: DeviceInfo[];
  /** Whether phones can reach the hub (the QR needs it). */
  phones: PhonesSetup | null;
}

/** The phone's own state (client 0007). */
export interface PhoneState {
  /** locked: the fingerprint is asked; pairing: a code from the URL is being redeemed; unpaired: no sign-in yet. */
  lock: "locked" | "open" | "unpaired" | "pairing";
  /** Why unlocking or pairing failed. */
  error: string | null;
  /** Notification permission: default (not asked), granted, denied, or unsupported. */
  notifications: "default" | "granted" | "denied" | "unsupported";
  /** Whether the app runs installed (home screen) or in a browser tab. */
  installed: boolean;
  /** Where a tapped notification leads (client 0007 decision 4); `at` changes with each tap. */
  open: { section: "questions" | "planning" | "owner"; topicId?: number; at: number } | null;
}

/** A project being opened: its host wakes up (decision 2), or it couldn't. */
export interface StartingState {
  projectId: string;
  name: string;
  /** Why it couldn't open; "Try again" opens it again. */
  error?: string;
  /** For the hub owner: the host's last log lines. */
  log?: string;
  /** The hub owner stopped it while it was open. */
  stopped?: boolean;
}

/** Everything the window shows. */
export interface Snapshot {
  /**
   * setup: not signed in to a hub; picker: signed in, no project open; starting: a project's host
   * wakes up (or failed to); folder: the place for the copy is asked; client: a project is open.
   */
  phase: "setup" | "picker" | "starting" | "folder" | "client";
  /** The desktop app or the phone app (client 0007). */
  platform: "pc" | "phone";
  /** The phone's lock and notifications; null on the PC. */
  phone: PhoneState | null;
  hub: HubState | null;
  starting: StartingState | null;
  /** The hub speaks a newer protocol: only the update is left. */
  mustUpdate: boolean;
  appVersion: string;
  /** The open project's address behind the hub (ws://hub/p/<id>/ws), the folder of its copy (the codebase itself on the hub's computer). */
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
  Extract<ClientMessage, { type: "invite.create" | "developer.revoke" | "developers.list" | "queue.list" | "question.handOn" | "activity.list" | "jobs.list" | "job.cancel" | "plan.history" | "questions.byFeature" | "agents.get" }>
>;

/** The hub owner's requests (hub 0001 decision 11). */
export type HubOwnerRequest = WithoutId<
  Extract<
    HubClientMessage,
    {
      type:
        | "hub.state"
        | "hub.project.add"
        | "hub.project.update"
        | "hub.project.remove"
        | "hub.project.start"
        | "hub.project.stop"
        | "hub.project.huddleJson"
        | "hub.invite.create"
        | "hub.person.remove"
        | "hub.person.revoke"
        | "hub.access.set"
        | "hub.activity"
        | "hub.device.revoke"
        | "hub.setup.check"
        | "hub.github"
        | "hub.setup.start"
        | "hub.setup.cancel"
        | "hub.setup.retry"
        | "hub.setup.open"
        | "hub.project.publish";
    }
  >
>;

export interface HuddleApi {
  snapshot(): Promise<Snapshot>;
  onSnapshot(listener: (s: Snapshot) => void): () => void;

  // setup and settings (decisions 7, 8)
  parseInvite(text: string): Promise<{ host: string; code: string } | null>;
  /** Where copies go by default: Documents\Huddle. */
  defaultPlace(): Promise<string>;
  pickFolder(current: string, title?: string): Promise<string | null>;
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
  /** Signs out of the hub on this computer. */
  leaveHost(): Promise<void>;
  openFolder(): Promise<void>;

  // projects (client 0006)
  /** Opens a project: the hub wakes its host, then the app connects (decisions 2, 9). */
  openProject(projectId: string): Promise<void>;
  /** Closes the open project and shows the picker. */
  showPicker(): Promise<void>;
  hubRequest(message: HubOwnerRequest): Promise<HubMessage | { error: string }>;

  // the other device (client 0007)
  /** Takes the connection back from the person's other device (hub 0002 decision 5). */
  useHere(): Promise<void>;
  /** A pairing code for a phone (PC only): the QR's address, the code and its expiry. */
  pairPhone(): Promise<{ code: string; url: string | null; expiresAt: string } | { error: string }>;
  /** Signs out this person's PC or phone. */
  removeDevice(kind: "pc" | "phone"): Promise<string | null>;
  /** Phone only: asks for the fingerprint or screen lock again. */
  unlock?(): Promise<void>;
  /** Phone only: asks for notification permission and subscribes. */
  enableNotifications?(): Promise<void>;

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

  // setting up a new project (client 0009)
  /** Loads the open project's setup and its conversation. */
  loadSetup(): Promise<void>;
  /** "Show the setup": the lead makes the card from what it knows. */
  showSetup(): Promise<void>;
  /** Confirms the newest card; the error's text, or null. `folders`: renamed ones, old → new; `github` null: local only. */
  confirmSetup(cardId: number, folders: Record<string, string>, github: GithubChoice | null): Promise<string | null>;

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
  "openProject",
  "showPicker",
  "hubRequest",
  "useHere",
  "pairPhone",
  "removeDevice",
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
  "loadSetup",
  "showSetup",
  "confirmSetup",
  "downloadUpdate",
  "installUpdate",
  "copyText",
] as const satisfies readonly Exclude<keyof HuddleApi, "onSnapshot" | "unlock" | "enableNotifications">[];
export type CallName = (typeof CALLS)[number];
