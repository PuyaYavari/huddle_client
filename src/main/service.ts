// The app's client service (client 0004, client 0006): it signs in to the hub, keeps the person's
// project cards (and, for the hub owner, the hub's view), opens one project at a time through the
// hub, and owns that project's connection, Session and copy of the codebase. It does setup (join
// with an invite, the folder, the checks) and settings, and tells the window about every change
// as a snapshot. No Electron here, so it can be tested on its own; index.ts adds the window, the
// tray, dialogs and updates.
//
// The copy (client 0004 decisions 16-18, product 0004 decision 12): on the hub's own computer the
// project's codebase itself is used; otherwise the copy goes in <place>\<codebase>, the place
// asked once and used for every project.
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { checkVersion, PROTOCOL_VERSION, type HostMessage, type HubMessage, type ProjectCard } from "@huddle/protocol";
import { configDir, forgetHub, loadHub, normalizeAddress, projectAddress, saveHub, updateHub, type HubEntry } from "../core/config.js";
import { Connection, type Auth } from "../core/connection.js";
import { cancelledNotice, goneNotice, HubConnection, setupMovedOn } from "../core/hub.js";
import { parseInvite } from "../core/invite.js";
import { checkRequires, type ToolCheck } from "../core/requires.js";
import { Session } from "../core/session.js";
import { copyDirIn, GitWorkspace, LocalWorkspace, moveOrigin, unusableDir } from "../core/workspace.js";
import type { CopyState, HubOwnerRequest, HubState, JoinRequest, Settings, Snapshot, StartingState, UpdateProgress } from "../shared/api.js";

export interface ServiceEvents {
  changed: [];
  /** The hub has a newer app (or this one is too old): index.ts points the updater at the hub. */
  updateSource: [source: { host: string; token: string }];
  /** A build is ready to try, or the agents stopped (client 0008): index.ts shows a notification. */
  notice: [notice: { projectId: string; title: string; text: string }];
}

const DEFAULT_SETTINGS: Settings = { startWithWindows: false, theme: "system" };

const SETTINGS_FILE = () => join(configDir(), "app-settings.json");

function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(readFileSync(SETTINGS_FILE(), "utf8")) as Partial<Settings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Documents\Huddle: where copies go by default, each in a folder named after its codebase (client 0004 decision 16). */
export function defaultPlace(): string {
  const docs = join(homedir(), "Documents");
  return join(existsSync(docs) ? docs : homedir(), "Huddle");
}

/** Whether a draft file holds unsent answers (the switcher's dot, client 0006 decision 3). */
function hasDrafts(file: string): boolean {
  try {
    const d = JSON.parse(readFileSync(file, "utf8")) as { drafts?: Record<string, unknown> } | null;
    return !!d && Object.keys(d.drafts ?? {}).length > 0;
  } catch {
    return false;
  }
}

export class ClientService extends EventEmitter<ServiceEvents> {
  // ---- the hub ----
  private hub: HubConnection | null = null;
  private entry: HubEntry | null = null;
  private hubState: HubState | null = null;
  private mustUpdate = false;
  private starting: StartingState | null = null;
  /** Times the open project was reopened after its host closed the connection (role changed): no loops. */
  private reopened = 0;
  /** While the phone has the connection: asks the hub what waits for this PC (client 0007 decision 8). */
  private pcPoll: NodeJS.Timeout | null = null;

  // ---- the open project ----
  private conn: Connection | null = null;
  private session: Session | null = null;
  private address: string | null = null;
  private folder: string | null = null;
  private needFolder = false;
  /** The welcome of a project whose copy isn't settled yet (client 0009: not while it is set up). */
  private copyWaits: Extract<HostMessage, { type: "welcome" }> | null = null;
  private copy: CopyState = { state: "none" };
  private workspace: GitWorkspace | LocalWorkspace | null = null;
  private codebase: string | null = null;
  private checks: ToolCheck[] | null = null;
  private unsubscribe: (() => void) | null = null;

  private setupError: string | null = null;
  private settings: Settings = loadSettings();
  private update: UpdateProgress = { state: "idle" };

  constructor(private readonly appVersion: string) {
    super();
  }

  /** Signs in to the hub remembered (carried over from a 0.3.x host the first time, decision 4). */
  start(): void {
    this.entry = loadHub();
    if (this.entry) this.connectHub(this.entry.address, { token: this.entry.token });
    else this.changed();
  }

  stop(): void {
    this.stopPcPoll();
    this.conn?.stop();
    this.hub?.stop();
  }

  snapshot(): Snapshot {
    const phase: Snapshot["phase"] = !this.hubState
      ? "setup"
      : !this.hubState.current
        ? "picker"
        : !this.session
          ? "starting"
          : this.needFolder
            ? "folder"
            : "client";
    return {
      phase,
      platform: "pc",
      phone: null,
      hub: this.hubState,
      starting: this.starting,
      mustUpdate: this.mustUpdate,
      appVersion: this.appVersion,
      host: this.address,
      folder: this.folder,
      copy: this.copy,
      session: this.session?.getState() ?? null,
      settings: this.settings,
      update: this.update,
      checks: this.checks,
      setupError: this.setupError,
    };
  }

  getSession(): Session | null {
    return this.session;
  }

  private changed(): void {
    this.emit("changed");
  }

  // ---- setup (client 0004 decision 7) --------------------------------------------------

  parseInvite(text: string): { host: string; code: string } | null {
    return parseInvite(text);
  }

  async join(req: JoinRequest): Promise<void> {
    this.setupError = null;
    let address: string;
    try {
      address = normalizeAddress(req.host);
    } catch {
      this.setupError = `"${req.host}" isn't a hub address. Use its Tailscale name or IP, e.g. 100.101.102.103.`;
      return this.changed();
    }
    this.connectHub(address, { code: req.code.trim().toUpperCase() });
  }

  // ---- the hub (client 0006) ---------------------------------------------------------

  private connectHub(address: string, auth: Auth): void {
    this.closeProject();
    this.hub?.stop();
    const hub = new HubConnection(address, auth);
    this.hub = hub;
    // Known hub: its screen (picker) shows at once, connecting; a join waits on the setup screen.
    this.hubState = this.entry ? this.emptyHubState(address) : null;
    hub.on("welcome", (w) => {
      if (this.hub !== hub) return;
      if (w.token) {
        this.entry = { address, token: w.token, name: w.person.name, projects: {} };
        saveHub(this.entry);
      } else if (this.entry && this.entry.name !== w.person.name) {
        this.entry = updateHub((e) => (e.name = w.person.name)) ?? this.entry;
      }
      this.setupError = null;
      this.hubState = {
        ...(this.hubState ?? this.emptyHubState(address)),
        connection: "connected",
        person: w.person,
        projects: w.projects,
        view: w.person.hubOwner ? (this.hubState?.view ?? null) : null,
        newApp: w.app && w.app.version !== this.appVersion ? w.app.version : null,
        local: w.local !== undefined,
        devices: w.devices ?? [],
        phones: w.phones ?? null,
      };
      delete this.hubState.retryInMs;
      delete this.hubState.elsewhere;
      delete this.hubState.pcWaiting;
      this.stopPcPoll();
      this.refreshDrafts();
      if (w.app && w.app.version !== this.appVersion && this.entry) this.emit("updateSource", { host: address, token: this.entry.token });
      // Reconnected with a project open: its own connection carries on. Otherwise the last one opens (decision 10);
      // after the move from 0.3.x that is the project the old host's copy went to.
      void this.carryOver(w.projects).then(() => {
        if (this.hub !== hub || !this.hubState || this.hubState.current) return;
        const last = this.entry?.last;
        if (last && w.projects.some((p) => p.id === last)) void this.openProject(last);
      });
      this.changed();
    });
    hub.on("message", (m) => {
      if (this.hub === hub) this.hubMessage(m);
    });
    hub.on("disconnected", ({ retryInMs }) => {
      if (this.hub !== hub || !this.hubState) return;
      this.hubState = { ...this.hubState, connection: "offline", retryInMs };
      this.changed();
    });
    hub.on("refused", (r) => {
      if (this.hub !== hub) return;
      if (r.reason === "version_mismatch" && r.update === "client" && checkVersion(PROTOCOL_VERSION, r.hostVersion).ok === false) {
        // Too old for this hub: only the update is left, from the hub.
        this.mustUpdate = true;
        if (this.entry) this.emit("updateSource", { host: address, token: this.entry.token });
        this.hubState = { ...(this.hubState ?? this.emptyHubState(address)), connection: "refused", refusedMessage: r.message };
        return this.changed();
      }
      if (r.reason === "bad_token" || r.reason === "revoked" || r.reason === "replaced" || !this.entry) {
        // Signed out, or a join that failed: back to setup with the reason.
        if (this.entry) forgetHub();
        this.entry = null;
        this.closeProject();
        this.hub = null;
        this.hubState = null;
        this.setupError = r.message;
        return this.changed();
      }
      if (r.elsewhere) {
        // In use on the phone (hub 0002 decision 5): the project closes; "Use here" takes it back and reopens it.
        const current = this.hubState?.current ?? null;
        this.closeProject();
        this.hubState = { ...(this.hubState ?? this.emptyHubState(address)), connection: "refused", refusedMessage: r.message, elsewhere: r.elsewhere, current };
        this.startPcPoll(address);
        return this.changed();
      }
      // E.g. a second window signed in with the same token: this one stays put, not reconnecting.
      this.hubState = { ...(this.hubState ?? this.emptyHubState(address)), connection: "refused", refusedMessage: r.message };
      this.changed();
    });
    hub.start();
    this.changed();
  }

  private emptyHubState(address: string): HubState {
    return { address, connection: "connecting", person: null, projects: [], drafts: [], view: null, current: null, notice: null, newApp: null, devices: [], phones: null };
  }

  /** What waits for this PC while the phone is connected: asked of the hub every 20 s without taking the connection. */
  private startPcPoll(address: string): void {
    this.stopPcPoll();
    const url = address.replace(/^ws/, "http").replace(/\/ws$/, "/api/cards");
    const poll = async () => {
      if (!this.entry || !this.hubState?.elsewhere) return;
      try {
        const r = await fetch(url, { headers: { Authorization: `Bearer ${this.entry.token}` } });
        if (!r.ok) return;
        const { projects } = (await r.json()) as { projects: ProjectCard[] };
        if (!this.hubState?.elsewhere) return;
        this.hubState = {
          ...this.hubState,
          pcWaiting: projects.filter((p) => p.waitingForPc).map((p) => ({ projectId: p.id, name: p.name, count: p.waitingForPc! })),
        };
        this.changed();
      } catch {
        // the hub is away: the next poll tries again
      }
    };
    void poll();
    this.pcPoll = setInterval(() => void poll(), 20_000);
  }

  private stopPcPoll(): void {
    if (this.pcPoll) clearInterval(this.pcPoll);
    this.pcPoll = null;
  }

  /** Takes the connection back from the phone (hub 0002 decision 5): signs in again and reopens the project. */
  useHere(): void {
    if (!this.entry || !this.hubState?.elsewhere) return;
    const current = this.hubState.current;
    if (current) this.entry = updateHub((e) => (e.last = current)) ?? this.entry;
    this.stopPcPoll();
    this.connectHub(this.entry.address, { token: this.entry.token });
  }

  /** A pairing code for the person's phone (hub 0002 decision 2). */
  async pairPhone(): Promise<{ code: string; url: string | null; expiresAt: string } | { error: string }> {
    if (!this.hub) return { error: "not signed in to a hub" };
    try {
      const r = await this.hub.request({ type: "hub.pair.create" });
      if (r.type !== "hub.pair") return { error: "the hub didn't make a code" };
      return { code: r.code, url: r.url, expiresAt: r.expiresAt };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }

  /** Signs out this person's phone (or this PC). */
  async removeDevice(kind: "pc" | "phone"): Promise<string | null> {
    if (!this.hub) return "not signed in to a hub";
    try {
      await this.hub.request({ type: "hub.device.revoke", kind });
      if (kind === "pc") this.leaveHost();
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }

  private hubMessage(m: HubMessage): void {
    if (!this.hubState) return;
    if (m.type === "hub.projects") {
      const current = this.hubState.current;
      const name = current ? this.cardName(current) : "";
      const before = this.hubState.projects.find((p) => p.id === current);
      this.hubState = { ...this.hubState, projects: m.projects };
      if (current && !m.projects.some((p) => p.id === current)) {
        // Access removed (product 0004 decision 11): back to the picker.
        this.closeProject();
        this.hubState = { ...this.hubState, current: null, notice: goneNotice(name, before) };
      } else if (current) {
        // A new project's host runs again after the creation (client 0009): back into it.
        if (setupMovedOn(before, m.projects.find((p) => p.id === current)) && this.session?.getState().connection !== "connected") {
          this.closeProject();
          void this.wake(current);
        }
        this.settleCopy(current);
      }
      this.refreshDrafts();
    } else if (m.type === "hub.view") {
      this.hubState = { ...this.hubState, view: m.view };
      // A failed project's log for the hub owner (decision 2).
      if (this.starting?.error) {
        const p = m.view.projects.find((x) => x.id === this.starting!.projectId);
        if (p?.error) this.starting = { ...this.starting, log: p.error };
      }
    } else if (m.type === "hub.devices") {
      this.hubState = { ...this.hubState, devices: m.devices };
    } else if (m.type === "hub.notice") {
      this.emit("notice", { projectId: m.projectId, title: `${this.cardName(m.projectId)}: ${m.kind === "built" ? "ready to try" : "stopped"}`, text: m.text });
    } else if (m.type === "app.available" && this.entry) {
      if (m.version !== this.appVersion) this.hubState = { ...this.hubState, newApp: m.version };
      this.emit("updateSource", { host: this.entry.address, token: this.entry.token });
    }
    this.changed();
  }

  private cardName(id: string): string {
    return this.hubState?.projects.find((p) => p.id === id)?.name ?? this.hubState?.view?.projects.find((p) => p.id === id)?.name ?? id;
  }

  private addressOf(projectId: string): string {
    return projectAddress(this.entry!.address, `/p/${projectId}/ws`);
  }

  private refreshDrafts(): void {
    if (!this.hubState || !this.entry) return;
    this.hubState = { ...this.hubState, drafts: this.hubState.projects.filter((p) => hasDrafts(Session.draftFileFor(this.addressOf(p.id)))).map((p) => p.id) };
  }

  /**
   * From 0.3.x (decision 4): the copy of the host that became this hub goes to its project, with its
   * drafts and recommendations, and its origin moves to the project's address behind the hub.
   */
  private async carryOver(projects: ProjectCard[]): Promise<void> {
    const entry = this.entry;
    if (!entry?.legacyDir || !projects.length) return;
    const dir = entry.legacyDir;
    const name = basename(dir).toLowerCase();
    const project = projects.find((p) => p.name.toLowerCase() === name || p.id === name) ?? (projects.length === 1 ? projects[0] : undefined);
    if (!project) return;
    const to = this.addressOf(project.id);
    for (const [from, target] of [
      [Session.draftFileFor(entry.address), Session.draftFileFor(to)],
      [Session.recommendationsFileFor(entry.address), Session.recommendationsFileFor(to)],
    ] as const) {
      try {
        if (existsSync(from) && !existsSync(target)) renameSync(from, target);
      } catch {
        // drafts are a convenience
      }
    }
    await moveOrigin(dir, entry.address, to).catch(() => false);
    this.entry =
      updateHub((e) => {
        e.projects[project.id] = { ...e.projects[project.id], dir };
        e.last ??= project.id;
        delete e.legacyDir;
      }) ?? this.entry;
    this.refreshDrafts();
    this.changed();
  }

  /** Opens a project: the hub wakes its host, then the app connects to it (decisions 2, 9). */
  async openProject(projectId: string): Promise<void> {
    if (!this.hub || !this.hubState || !this.entry) return;
    if (this.hubState.current === projectId && this.session) return;
    this.closeProject();
    this.reopened = 0;
    this.hubState = { ...this.hubState, current: projectId, notice: null };
    this.entry = updateHub((e) => (e.last = projectId)) ?? this.entry;
    await this.wake(projectId);
  }

  private async wake(projectId: string): Promise<void> {
    const hub = this.hub!;
    this.starting = { projectId, name: this.cardName(projectId) };
    this.changed();
    try {
      const ready = await hub.request({ type: "hub.open", projectId });
      if (this.hubState?.current !== projectId || this.hub !== hub) return;
      if (ready.type !== "hub.ready") throw new Error("the hub didn't open the project");
      this.starting = null;
      this.openSession(projectId, ready.path);
    } catch (e) {
      if (this.hubState?.current !== projectId) return;
      const p = this.hubState.view?.projects.find((x) => x.id === projectId);
      this.starting = { projectId, name: this.cardName(projectId), error: (e as Error).message, ...(p?.error ? { log: p.error } : {}) };
      this.changed();
    }
  }

  /** Closes the open project and shows the picker. */
  showPicker(): void {
    this.closeProject();
    if (this.hubState) this.hubState = { ...this.hubState, current: null };
    this.refreshDrafts();
    this.changed();
  }

  /** The hub owner's requests (decision 1): the reply, or the error's text. */
  async hubRequest(message: HubOwnerRequest): Promise<HubMessage | { error: string }> {
    if (!this.hub) return { error: "not signed in to a hub" };
    try {
      const name = message.type === "hub.setup.cancel" ? this.cardName(message.projectId) : "";
      const r = await this.hub.request(message);
      if (r.type === "hub.setup.cancelled") {
        this.showPicker();
        if (this.hubState) this.hubState = { ...this.hubState, notice: cancelledNotice(name, r.keptFolder) };
        this.changed();
      }
      return r;
    } catch (e) {
      return { error: (e as Error).message };
    }
  }

  /**
   * The copy, once per connection: the codebase itself on the hub's computer (decision 12). A
   * project being set up has nothing to copy yet: it waits until it's ready (client 0009).
   */
  private settleCopy(projectId: string): void {
    const w = this.copyWaits;
    const card = this.hubState?.projects.find((p) => p.id === projectId);
    if (!w || !this.session || !card || card.setup) return;
    this.copyWaits = null;
    if (w.local) {
      if (!(this.workspace instanceof LocalWorkspace) || this.workspace.dir !== w.local.codebase) {
        this.workspace = new LocalWorkspace(w.local.codebase);
        this.folder = w.local.codebase;
        this.needFolder = false;
        this.copy = { state: "local" };
        this.session.setWorkspace(this.workspace);
      }
    } else if (!this.workspace) {
      const known = this.entry?.projects[projectId]?.dir;
      const place = this.entry?.place;
      if (known) this.useCopy(known);
      else if (place) void this.placeCopy(projectId, place);
      else this.needFolder = true;
    }
  }

  // ---- the open project ----------------------------------------------------------------

  /** Signs in to the project's host through the hub and wires the Session; the copy is set up on the welcome. */
  private openSession(projectId: string, path: string): void {
    const address = projectAddress(this.entry!.address, path);
    const token = this.entry!.token;
    this.address = address;
    const conn = new Connection({ address, auth: { token }, headers: { Authorization: `Bearer ${token}` } });
    const session = new Session(conn, Session.draftFileFor(address), {
      host: address,
      appVersion: this.appVersion,
      checkRequires: (r) => checkRequires(r),
      recommendationsFile: Session.recommendationsFileFor(address),
    });
    this.conn = conn;
    this.session = session;
    this.unsubscribe = session.subscribe(() => this.changed());
    conn.on("welcome", (w) => {
      this.codebase = w.codebase ?? null;
      this.reopened = 0;
      session.welcomed(w);
      this.copyWaits = w;
      this.settleCopy(projectId);
      void this.runChecks();
    });
    conn.on("status", (s) => session.handle(s));
    conn.on("message", (m) => session.handle(m));
    conn.on("disconnected", ({ retryInMs, status }) => {
      if (this.conn !== conn) return;
      const name = this.cardName(projectId);
      // The hub owner stopped the project while it was open (host 0007 decision 1): no waking it again by reconnecting.
      if (session.getState().status?.state === "stopping") return this.projectClosed(projectId, { name, error: `${name} was stopped on the hub.`, stopped: true });
      if (status === 401 || status === 403 || status === 404) {
        this.closeProject();
        if (this.hubState) this.hubState = { ...this.hubState, current: null, notice: status === 403 ? `You no longer have access to ${name}.` : `${name} isn't available.` };
        return this.changed();
      }
      if (status === 503) return this.projectClosed(projectId, { name, error: `${name} isn't running.` });
      session.disconnected(retryInMs);
    });
    conn.on("refused", (r) => {
      if (this.conn !== conn) return;
      // The hub closed it: access or role changed (product 0004 decision 11). Open it again once; the hub decides.
      if (r.reason === "revoked" && this.reopened < 1) {
        this.reopened++;
        this.closeProject();
        void this.wake(projectId);
        return;
      }
      if (r.reason === "version_mismatch" && checkVersion(PROTOCOL_VERSION, r.hostVersion).ok === false && r.update === "client") {
        session.mustUpdate();
        if (this.entry) this.emit("updateSource", { host: this.entry.address, token: this.entry.token });
      }
      session.refused(r.message);
    });
    conn.start();
    this.changed();
  }

  /** The project's connection ended for good: the starting screen with the reason and "Try again". */
  private projectClosed(projectId: string, state: Omit<StartingState, "projectId">): void {
    this.closeProject();
    if (this.hubState) this.hubState = { ...this.hubState, current: projectId };
    this.starting = { projectId, ...state };
    this.changed();
  }

  private closeProject(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.conn?.stop();
    this.conn = null;
    this.session = null;
    this.address = null;
    this.folder = null;
    this.needFolder = false;
    this.workspace = null;
    this.copy = { state: "none" };
    this.codebase = null;
    this.checks = null;
    this.starting = null;
    this.copyWaits = null;
  }

  async checkPlace(place: string): Promise<{ folder: string; error: string | null }> {
    const folder = copyDirIn(place, this.codebase);
    if (!this.address) return { folder, error: "No project open." };
    try {
      return { folder, error: (await unusableDir(folder, this.address)) ?? null };
    } catch (e) {
      return { folder, error: (e as Error).message };
    }
  }

  /** The place for copies, asked once (decision 12): this project's copy goes in <place>\<codebase>, and the code comes at once. */
  async chooseFolder(place: string): Promise<string | null> {
    const projectId = this.hubState?.current;
    if (!this.address || !this.session || !projectId) return "No project open.";
    const { folder, error } = await this.checkPlace(place);
    if (error) return error;
    this.entry =
      updateHub((e) => {
        e.place = place;
        e.projects[projectId] = { ...e.projects[projectId], dir: folder };
      }) ?? this.entry;
    this.needFolder = false;
    this.useCopy(folder);
    return null;
  }

  /** A project opened the first time with the place known: its copy goes there at once. */
  private async placeCopy(projectId: string, place: string): Promise<void> {
    const { folder, error } = await this.checkPlace(place);
    if (this.hubState?.current !== projectId) return;
    if (error) {
      // E.g. a folder of that name that isn't this project's copy: ask for another place.
      this.needFolder = true;
      return this.changed();
    }
    this.entry = updateHub((e) => (e.projects[projectId] = { ...e.projects[projectId], dir: folder })) ?? this.entry;
    this.useCopy(folder);
  }

  retryCopy(): void {
    if (this.workspace instanceof GitWorkspace) this.useCopy(this.workspace.dir);
  }

  /** Uses (and if needed makes) the copy in `folder`. */
  private useCopy(folder: string): void {
    if (!this.address || !this.session) return;
    const ws = new GitWorkspace(this.address, () => this.entry?.token ?? "", folder);
    this.workspace = ws;
    this.folder = folder;
    this.session.setWorkspace(ws);
    this.copy = { state: "cloning", stage: "Getting the code" };
    this.changed();
    ws.clone((p) => {
      if (this.workspace !== ws) return;
      this.copy = { state: "cloning", stage: p.stage, ...(p.percent !== undefined ? { percent: p.percent } : {}) };
      this.changed();
    }).then(
      () => {
        if (this.workspace !== ws) return;
        this.copy = { state: "ready" };
        this.changed();
      },
      (e: Error) => {
        if (this.workspace !== ws) return;
        this.copy = { state: "error", error: e.message };
        this.changed();
      },
    );
  }

  /** The checks of what the codebase needs (client 0004 decisions 7, 12). */
  async runChecks(): Promise<void> {
    const requires = this.session?.getState().requires ?? {};
    this.checks = Object.keys(requires).length ? await checkRequires(requires) : [];
    this.changed();
  }

  // ---- settings (client 0004 decision 8) ----------------------------------------------

  setSettings(patch: Partial<Settings>): Settings {
    this.settings = { ...this.settings, ...patch };
    try {
      mkdirSync(configDir(), { recursive: true });
      writeFileSync(SETTINGS_FILE(), JSON.stringify(this.settings, null, 2));
    } catch {
      // settings are a convenience
    }
    this.changed();
    return this.settings;
  }

  /** Moves the open project's copy to <place>\<codebase>: the code is fetched there at once. */
  async moveFolder(place: string): Promise<string | null> {
    if (this.copy.state === "local") return "This is the hub's computer: Huddle uses the project's codebase itself.";
    return this.chooseFolder(place);
  }

  /** Signs out of the hub on this computer. */
  leaveHost(): void {
    this.stopPcPoll();
    forgetHub();
    this.entry = null;
    this.closeProject();
    this.hub?.stop();
    this.hub = null;
    this.hubState = null;
    this.mustUpdate = false;
    this.changed();
  }

  setUpdate(update: UpdateProgress): void {
    this.update = update;
    this.changed();
  }

  /** For the updater: the hub's address and the token. */
  updateSourceNow(): { host: string; token: string } | null {
    return this.entry ? { host: this.entry.address, token: this.entry.token } : null;
  }
}
