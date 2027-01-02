// The phone app's service (client 0007 decision 5): the same `window.huddle` the desktop window
// gets, implemented in the page. It pairs with the code from the PC app's QR (hub 0002 decision 2),
// keeps the phone's own sign-in and lock, signs in to the hub, opens one project at a time with a
// single-use ticket per connection (browsers can't send the token in a header), and runs the same
// Session as the desktop app without a copy of the codebase: commands and changes wait for the PC.
import { checkVersion, PROTOCOL_VERSION, type HubMessage } from "@huddle/protocol";
import { Connection } from "../core/connection";
import { cancelledNotice, goneNotice, HubConnection, setupMovedOn, type HubAuth } from "../core/hub";
import { Session } from "../core/session";
import type { HubOwnerRequest, HubState, HuddleApi, PhoneState, Settings, Snapshot, StartingState } from "../shared/api";
import { createLock, lockAvailable, unlock } from "./lock";
import { permission, subscribe } from "./push";
import * as vfs from "./vfs";

const CONFIG = "/huddle/phone.json";

interface PhoneConfig {
  /** wss://<name>.ts.net/ws */
  address: string;
  token: string;
  name: string;
  /** The passkey's id (lock.ts). */
  lockId: string;
  /** The project open last. */
  last?: string;
  settings?: Partial<Settings>;
}

const loadConfig = (): PhoneConfig | null => {
  try {
    return JSON.parse(vfs.read(CONFIG) ?? "null") as PhoneConfig | null;
  } catch {
    return null;
  }
};
const saveConfig = (c: PhoneConfig | null) => vfs.write(CONFIG, c ? JSON.stringify(c) : null);
const draftFile = (address: string) => `/huddle/drafts/${address.replace(/[^a-z0-9]+/gi, "_")}.json`;

/** How long the app may be in the background before the lock is asked again (decision 6: each time it opens). */
const RELOCK_MS = 10_000;

/** The look, kept on the phone itself (it outlives signing out, unlike the sign-in). */
const THEME_KEY = "huddle.theme";
const loadTheme = (): Settings["theme"] => {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
};
/** styles.css follows the phone's setting unless <html data-theme> says light or dark. */
const applyTheme = (theme: Settings["theme"]) => {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
};

export interface MobileOptions {
  appVersion: string;
  /** The hub's address (default: this page's host). */
  hubAddress?: string;
  /** What the phone calls itself at the hub (shown in Hub > Users). */
  deviceName?: string;
}

export class MobileService implements HuddleApi {
  private config: PhoneConfig | null = loadConfig();
  private readonly listeners = new Set<(s: Snapshot) => void>();
  private phone: PhoneState = { lock: "unpaired", error: null, notifications: permission(), installed: matchMedia("(display-mode: standalone)").matches, open: null };
  private hub: HubConnection | null = null;
  private hubState: HubState | null = null;
  private pushKey: string | null = null;
  private starting: StartingState | null = null;
  private conn: Connection | null = null;
  private session: Session | null = null;
  private unsubscribe: (() => void) | null = null;
  private hiddenAt = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  private settings: Settings = { startWithWindows: false, theme: loadTheme() };

  constructor(private readonly opts: MobileOptions) {
    applyTheme(this.settings.theme);
  }

  private get address(): string {
    return this.opts.hubAddress ?? `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;
  }

  /** From the page's start: a pairing code in the URL, the lock, or "pair from your PC". */
  start(hash = location.hash): void {
    const params = new URLSearchParams(hash.replace(/^#/, ""));
    const code = params.get("pair");
    const open = params.get("open");
    if (open) this.openTarget(open);
    if (code) {
      history.replaceState(null, "", location.pathname);
      void this.pair(code);
    } else if (this.config) {
      this.phone = { ...this.phone, lock: "locked" };
      void this.unlock();
    }
    this.changed();
    document.addEventListener("visibilitychange", () => this.visibility());
  }

  // ---- the lock and pairing ----------------------------------------------------------

  private async pair(code: string): Promise<void> {
    this.phone = { ...this.phone, lock: "pairing", error: null };
    this.changed();
    // No screen lock, no pairing (client 0007 decision 3): the passkey comes first.
    if (!(await lockAvailable())) return this.failPairing("This phone has no screen lock. Set a fingerprint or screen lock in the phone's settings, then scan the QR code again.");
    let lockId: string;
    try {
      lockId = await createLock(this.opts.deviceName ?? "Huddle");
    } catch (e) {
      return this.failPairing(`The fingerprint wasn't set up (${(e as Error).message}). Scan the QR code again to retry.`);
    }
    this.connectHub({ pair: code }, lockId);
  }

  private failPairing(error: string): void {
    this.phone = { ...this.phone, lock: this.config ? "locked" : "unpaired", error };
    this.changed();
  }

  async unlock(): Promise<void> {
    if (!this.config) return;
    try {
      await unlock(this.config.lockId);
    } catch (e) {
      // Replaced by a newer request (a tap on Unlock): that one decides.
      if ((e as Error).name === "AbortError") return;
      // Said, not silent: a button that seems to do nothing was the complaint.
      const error = (e as Error).name === "NotAllowedError" ? "Not unlocked (cancelled or timed out). Tap Unlock to try again." : `Couldn't unlock: ${(e as Error).message}`;
      this.phone = { ...this.phone, lock: "locked", error };
      return this.changed();
    }
    this.phone = { ...this.phone, lock: "open", error: null };
    if (!this.hub) {
      // A hub state from the start, so a failed connection shows "Can't reach the hub", not the PC's setup.
      if (!this.hubState) this.hubState = this.emptyHubState();
      this.connectHub({ token: this.config.token });
    }
    this.changed();
  }

  private visibility(): void {
    if (document.visibilityState === "hidden") {
      this.hiddenAt = Date.now();
      return;
    }
    if (!this.hiddenAt || Date.now() - this.hiddenAt < RELOCK_MS || this.phone.lock !== "open") return;
    this.hiddenAt = 0;
    // Back from the background: the lock again, and fresh connections (a phone's sockets die quietly while asleep).
    this.phone = { ...this.phone, lock: "locked", notifications: permission() };
    const current = this.hubState?.current ?? null;
    this.hub?.stop();
    this.hub = null;
    this.closeProject();
    if (this.hubState) this.hubState = { ...this.hubState, connection: "connecting", current };
    if (current && this.config) this.config = this.saveLast(current);
    this.changed();
    // A moment later: right at "visible" the page may not have focus yet, and Android then never shows the prompt.
    setTimeout(() => void this.unlock(), 400);
  }

  // ---- the hub -------------------------------------------------------------------------

  private connectHub(auth: HubAuth, lockId?: string): void {
    this.hub?.stop();
    const hub = new HubConnection(this.address, auth, { clientName: this.opts.deviceName ?? "Phone" });
    this.hub = hub;
    hub.on("welcome", (w) => {
      if (this.hub !== hub) return;
      if (w.token) {
        // Paired: this phone's own sign-in, kept with the lock.
        this.config = { address: this.address, token: w.token, name: w.person.name, lockId: lockId ?? this.config?.lockId ?? "" };
        saveConfig(this.config);
        this.phone = { ...this.phone, lock: "open", error: null };
      }
      this.pushKey = w.push?.publicKey ?? null;
      this.hubState = {
        address: this.address,
        connection: "connected",
        person: w.person,
        projects: w.projects,
        drafts: this.draftsOf(w.projects.map((p) => p.id)),
        view: w.person.hubOwner ? (this.hubState?.view ?? null) : null,
        current: this.hubState?.current ?? null,
        notice: this.hubState?.notice ?? null,
        newApp: null,
        devices: w.devices ?? [],
        phones: w.phones ?? null,
      };
      // Keep the hub's copy of the subscription current once notifications are allowed.
      if (this.pushKey && permission() === "granted") void this.sendSubscription(false);
      const target = this.hubState.current ?? this.config?.last;
      if (!this.session && target && w.projects.some((p) => p.id === target)) void this.openProject(target);
      else if (!this.session && w.projects.length === 1) void this.openProject(w.projects[0]!.id);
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
      this.hub = null;
      if (r.elsewhere) {
        // In use on the PC (hub 0002 decision 5): "Use here" takes it back.
        this.closeProject();
        this.hubState = { ...(this.hubState ?? this.emptyHubState()), connection: "refused", refusedMessage: r.message, elsewhere: r.elsewhere, current: this.hubState?.current ?? null };
        return this.changed();
      }
      if (r.reason === "version_mismatch" && r.update === "client" && checkVersion(PROTOCOL_VERSION, r.hostVersion).ok === false) {
        // The hub has a newer phone app: loading the page again gets it.
        location.reload();
        return;
      }
      if (r.reason === "bad_token" || r.reason === "revoked" || r.reason === "replaced" || r.reason === "bad_code" || r.reason === "expired_code" || !this.config) {
        if (r.reason !== "bad_code" && r.reason !== "expired_code") {
          saveConfig(null);
          this.config = null;
        }
        this.closeProject();
        this.hubState = null;
        this.phone = { ...this.phone, lock: this.config ? "locked" : "unpaired", error: r.message };
        return this.changed();
      }
      this.hubState = { ...(this.hubState ?? this.emptyHubState()), connection: "refused", refusedMessage: r.message };
      this.changed();
    });
    hub.start();
  }

  private emptyHubState(): HubState {
    return { address: this.address, connection: "connecting", person: null, projects: [], drafts: [], view: null, current: null, notice: null, newApp: null, devices: [], phones: null };
  }

  private hubMessage(m: HubMessage): void {
    if (!this.hubState) return;
    if (m.type === "hub.projects") {
      const current = this.hubState.current;
      const before = this.hubState.projects.find((p) => p.id === current);
      this.hubState = { ...this.hubState, projects: m.projects, drafts: this.draftsOf(m.projects.map((p) => p.id)) };
      if (current && !m.projects.some((p) => p.id === current)) {
        this.closeProject();
        this.hubState = { ...this.hubState, current: null, notice: goneNotice(before?.name ?? current, before) };
      } else if (current && setupMovedOn(before, m.projects.find((p) => p.id === current)) && this.session?.getState().connection !== "connected") {
        // A new project's host runs again after the creation (client 0009): back into it.
        this.closeProject();
        void this.openProject(current);
      }
    } else if (m.type === "hub.view") {
      this.hubState = { ...this.hubState, view: m.view };
    } else if (m.type === "hub.devices") {
      this.hubState = { ...this.hubState, devices: m.devices };
    } else if (m.type === "hub.notice") {
      // In the app the hub tells the phone instead of a push (client 0008).
      this.hubState = { ...this.hubState, notice: `${this.cardName(m.projectId)}: ${m.text}` };
    }
    this.changed();
  }

  private draftsOf(ids: string[]): string[] {
    return ids.filter((id) => {
      try {
        const d = JSON.parse(vfs.read(draftFile(this.projectAddress(`/p/${id}/ws`))) ?? "null") as { drafts?: object } | null;
        return !!d && Object.keys(d.drafts ?? {}).length > 0;
      } catch {
        return false;
      }
    });
  }

  private cardName(id: string): string {
    return this.hubState?.projects.find((p) => p.id === id)?.name ?? id;
  }

  private projectAddress(path: string, ticket?: string): string {
    const u = new URL(this.address);
    return `${u.protocol}//${u.host}${path}${ticket ? `?ticket=${encodeURIComponent(ticket)}` : ""}`;
  }

  private saveLast(projectId: string): PhoneConfig {
    const c = { ...this.config!, last: projectId };
    saveConfig(c);
    return c;
  }

  // ---- projects ------------------------------------------------------------------------

  async openProject(projectId: string): Promise<void> {
    if (!this.hub || !this.hubState) return;
    if (this.hubState.current === projectId && this.session) return;
    this.closeProject();
    this.hubState = { ...this.hubState, current: projectId, notice: null };
    if (this.config) this.config = this.saveLast(projectId);
    const hub = this.hub;
    this.starting = { projectId, name: this.cardName(projectId) };
    this.changed();
    let first: string;
    try {
      first = await this.ticketFor(projectId);
    } catch (e) {
      if (this.hubState?.current !== projectId) return;
      this.starting = { projectId, name: this.cardName(projectId), error: (e as Error).message };
      return this.changed();
    }
    if (this.hub !== hub || this.hubState?.current !== projectId) return;
    this.starting = null;
    this.openSession(projectId, first);
  }

  /** hub.open: wakes the host and gives a single-use address for one connection. */
  private async ticketFor(projectId: string): Promise<string> {
    const ready = await this.hub!.request({ type: "hub.open", projectId });
    if (ready.type !== "hub.ready") throw new Error("the hub didn't open the project");
    return this.projectAddress(ready.path, ready.ticket);
  }

  private openSession(projectId: string, first: string): void {
    const address = this.projectAddress(`/p/${projectId}/ws`);
    let next: string | null = first;
    const conn = new Connection({
      address,
      auth: { token: this.config!.token },
      // Each attempt needs its own ticket.
      resolveAddress: async () => {
        const a = next ?? (await this.ticketFor(projectId));
        next = null;
        return a;
      },
    });
    const session = new Session(conn, draftFile(address), { host: address, appVersion: this.opts.appVersion, recommendationsFile: null });
    this.conn = conn;
    this.session = session;
    this.unsubscribe = session.subscribe(() => this.changed());
    conn.on("welcome", (w) => session.welcomed(w));
    conn.on("status", (s) => session.handle(s));
    conn.on("message", (m) => session.handle(m));
    conn.on("disconnected", ({ retryInMs, status }) => {
      if (this.conn !== conn) return;
      const name = this.cardName(projectId);
      if (session.getState().status?.state === "stopping") return this.projectClosed(projectId, { name, error: `${name} was stopped on the hub.`, stopped: true });
      if (status === 403 || status === 404) {
        this.closeProject();
        if (this.hubState) this.hubState = { ...this.hubState, current: null, notice: status === 403 ? `You no longer have access to ${name}.` : `${name} isn't available.` };
        return this.changed();
      }
      if (status === 503) return this.projectClosed(projectId, { name, error: `${name} isn't running.` });
      session.disconnected(retryInMs);
    });
    conn.on("refused", (r) => {
      if (this.conn !== conn) return;
      // The hub's own refusal (in use on the PC) says what to show; here only the project's.
      if (r.reason === "duplicate") return;
      session.refused(r.message);
    });
    conn.start();
    this.changed();
  }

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
    this.starting = null;
  }

  async showPicker(): Promise<void> {
    this.closeProject();
    if (this.hubState) this.hubState = { ...this.hubState, current: null, drafts: this.draftsOf(this.hubState.projects.map((p) => p.id)) };
    this.changed();
  }

  async hubRequest(message: HubOwnerRequest): Promise<HubMessage | { error: string }> {
    if (!this.hub) return { error: "not signed in to a hub" };
    try {
      const name = message.type === "hub.setup.cancel" ? this.cardName(message.projectId) : "";
      const r = await this.hub.request(message);
      if (r.type === "hub.setup.cancelled") {
        await this.showPicker();
        if (this.hubState) this.hubState = { ...this.hubState, notice: cancelledNotice(name, r.keptFolder) };
        this.changed();
      }
      return r;
    } catch (e) {
      return { error: (e as Error).message };
    }
  }

  // ---- the other device ----------------------------------------------------------------

  async useHere(): Promise<void> {
    if (!this.config || !this.hubState?.elsewhere) return;
    const current = this.hubState.current;
    this.hubState = { ...this.hubState, connection: "connecting", current };
    delete this.hubState.elsewhere;
    delete this.hubState.refusedMessage;
    this.connectHub({ token: this.config.token });
    this.changed();
  }

  async pairPhone(): Promise<{ error: string }> {
    return { error: "add a phone from Huddle on your PC" };
  }

  async removeDevice(kind: "pc" | "phone"): Promise<string | null> {
    if (!this.hub) return "not connected to the hub";
    try {
      await this.hub.request({ type: "hub.device.revoke", kind });
    } catch (e) {
      return (e as Error).message;
    }
    if (kind === "phone") {
      this.hub.stop();
      this.hub = null;
      this.closeProject();
      saveConfig(null);
      this.config = null;
      this.hubState = null;
      this.phone = { ...this.phone, lock: "unpaired", error: null };
      this.changed();
    }
    return null;
  }

  // ---- notifications (client 0007 decisions 4, 7) ----------------------------------------

  async enableNotifications(): Promise<void> {
    await this.sendSubscription(true);
  }

  private async sendSubscription(ask: boolean): Promise<void> {
    try {
      const sub = this.pushKey ? await subscribe(this.pushKey, ask) : null;
      this.phone = { ...this.phone, notifications: permission() };
      if (sub && this.hub) {
        await this.hub.request({
          type: "hub.push.subscribe",
          subscription: { endpoint: sub.endpoint!, keys: { p256dh: sub.keys!.p256dh!, auth: sub.keys!.auth! } },
        });
      }
    } catch (e) {
      this.phone = { ...this.phone, notifications: permission(), error: `Notifications: ${(e as Error).message}` };
    }
    this.changed();
  }

  /** A tapped notification: "<kind>:<projectId>[:<topicId>]" (the service worker's URL or message). */
  openTarget(target: string): void {
    const [kind, projectId, topic] = target.split(":");
    const section = kind === "approval" ? "owner" : kind === "planning" ? "planning" : "questions";
    const topicId = topic ? Number(topic) : undefined;
    this.phone = { ...this.phone, open: { section, ...(topicId ? { topicId } : {}), at: Date.now() } };
    if (projectId && this.hubState && this.hubState.current !== projectId) void this.openProject(projectId);
    else if (projectId && this.config) this.config = this.saveLast(projectId);
    if (topicId && this.session) void this.session.openTopic(topicId);
    this.changed();
  }

  // ---- the window's side -------------------------------------------------------------------

  async snapshot(): Promise<Snapshot> {
    return this.snap();
  }

  onSnapshot(listener: (s: Snapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private snap(): Snapshot {
    const phase: Snapshot["phase"] = !this.hubState ? "setup" : !this.hubState.current ? "picker" : !this.session ? "starting" : "client";
    return {
      phase,
      platform: "phone",
      phone: this.phone,
      hub: this.hubState,
      starting: this.starting,
      mustUpdate: false,
      appVersion: this.opts.appVersion,
      host: null,
      folder: null,
      copy: { state: "none" },
      session: this.session?.getState() ?? null,
      settings: this.settings,
      update: { state: "idle" },
      checks: [],
      setupError: null,
    };
  }

  private changed(): void {
    // Snapshots at most every 50 ms, like the desktop app's.
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      const s = this.snap();
      for (const l of this.listeners) l(s);
    }, 50);
  }

  // ---- the session's actions, as in the desktop app ------------------------------------------

  private get s(): Session | null {
    return this.session;
  }
  async requestBatch() {
    await this.s?.requestBatch();
  }
  async setDraft(id: number, d: Parameters<HuddleApi["setDraft"]>[1]) {
    this.s?.setDraft(id, d);
  }
  async submit(next: boolean) {
    return (await this.s?.submit(next)) ?? false;
  }
  async stopBatch() {
    return (await this.s?.stopBatch()) ?? false;
  }
  async clarify(id: number, text: string) {
    await this.s?.clarify(id, text);
  }
  async collisionChoice(id: number, c: "mine" | "theirs" | "owner") {
    await this.s?.collisionChoice(id, c);
  }
  async collisionDecide(id: number, d: Parameters<HuddleApi["collisionDecide"]>[1]) {
    await this.s?.collisionDecide(id, d);
  }
  async messageLead(text: string) {
    await this.s?.messageLead(text);
  }
  async approvalDecision(id: number, ok: boolean, note?: string) {
    await this.s?.approvalDecision(id, ok, note);
  }
  async ownerRequest(m: Parameters<HuddleApi["ownerRequest"]>[0]) {
    return (await this.s?.ownerRequest(m)) ?? { error: "not connected" };
  }
  async refreshOverview() {
    await this.s?.requestOverviewRefresh();
  }
  async planningVisible(v: boolean) {
    this.s?.setPlanningVisible(v);
  }
  async openTopic(id: number) {
    await this.s?.openTopic(id);
  }
  async startTopic(spec: Parameters<HuddleApi["startTopic"]>[0]) {
    await this.s?.startTopic(spec);
  }
  async sendTopic(text: string) {
    await this.s?.sendTopic(text);
  }
  async loadSetup() {
    await this.s?.loadSetup();
  }
  async showSetup() {
    await this.s?.showSetup();
  }
  async confirmSetup(...a: Parameters<HuddleApi["confirmSetup"]>) {
    return this.s ? this.s.confirmSetup(...a) : "not connected";
  }
  async applyProposal(id: number) {
    await this.s?.applyProposal(id);
  }
  async rejectProposal(id: number, reason?: string) {
    await this.s?.rejectProposal(id, reason);
  }
  async reorderPlan(keys: string[]) {
    await this.s?.reorder(keys);
  }
  async copyText(text: string) {
    await navigator.clipboard?.writeText(text);
  }

  // ---- PC-only: commands, changes, the copy, setup and updates (product 0005 decision 8) ----------

  async decideCommand() {}
  async reportCommand() {}
  async stopCommand() {}
  async recommend() {}
  async parseInvite() {
    return null;
  }
  async defaultPlace() {
    return "";
  }
  async pickFolder() {
    return null;
  }
  async checkPlace() {
    return { folder: "", error: "not on a phone" };
  }
  async join() {}
  async chooseFolder() {
    return "not on a phone";
  }
  async retryCopy() {}
  async runChecks() {}
  async setSettings(s: Partial<Settings>) {
    if (!s.theme) return;
    this.settings = { ...this.settings, theme: s.theme };
    try {
      localStorage.setItem(THEME_KEY, s.theme);
    } catch {
      /* private mode: this visit only */
    }
    applyTheme(s.theme);
    this.changed();
  }
  async moveFolder() {
    return "not on a phone";
  }
  async leaveHost() {
    await this.removeDevice("phone");
  }
  async openFolder() {}
  async downloadUpdate() {}
  async installUpdate() {
    location.reload();
  }
}
