// The app's client service (client 0004): what the terminal client's cli.ts did, for the
// desktop app. It owns the connection, the Session and the copy of the codebase, does setup
// (join with an invite, the folder, the checks) and settings, and tells the window about every
// change as a snapshot. No Electron here, so it can be tested on its own; index.ts adds the
// window, the tray, dialogs and updates.
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { checkVersion, PROTOCOL_VERSION } from "@huddle/protocol";
import { configDir, forgetHost, loadConfig, normalizeAddress, rememberHost, setHostDir } from "../core/config.js";
import { Connection, type Auth } from "../core/connection.js";
import { parseInvite } from "../core/invite.js";
import { checkRequires, type ToolCheck } from "../core/requires.js";
import { Session } from "../core/session.js";
import { cloneDirFor, GitWorkspace, unusableDir } from "../core/workspace.js";
import type { JoinRequest, Settings, Snapshot, UpdateProgress } from "../shared/api.js";

export interface ServiceEvents {
  changed: [];
  /** The host has a newer app (or this one is too old): index.ts points the updater at the host. */
  updateSource: [source: { host: string; token: string }];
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

/** Documents\Huddle\<codebase> (client 0004 "Design": the default folder). */
export function defaultFolder(codebase: string | null): string {
  const docs = join(homedir(), "Documents");
  const safe = (codebase ?? "Project").replace(/[<>:"/\\|?*]+/g, "_") || "Project";
  return join(existsSync(docs) ? docs : homedir(), "Huddle", safe);
}

export class ClientService extends EventEmitter<ServiceEvents> {
  private conn: Connection | null = null;
  private session: Session | null = null;
  private address: string | null = null;
  private token = "";
  private folder: string | null = null;
  private setupError: string | null = null;
  private checks: ToolCheck[] | null = null;
  private settings: Settings = loadSettings();
  private update: UpdateProgress = { state: "idle" };
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly appVersion: string) {
    super();
  }

  /** Connects to the host joined last, if any (decision 18: the terminal client's config is used as it is). */
  start(): void {
    const config = loadConfig();
    const address = config.defaultHost;
    const entry = address ? config.hosts[address] : undefined;
    if (address && entry) this.open(address, { token: entry.token }, entry.dir ?? cloneDirFor(address));
    else this.changed();
  }

  stop(): void {
    this.conn?.stop();
  }

  snapshot(): Snapshot {
    return {
      phase: this.session ? "client" : "setup",
      appVersion: this.appVersion,
      host: this.address,
      folder: this.folder,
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

  // ---- setup (decision 7) -----------------------------------------------------------

  parseInvite(text: string): { host: string; code: string } | null {
    return parseInvite(text);
  }

  async checkFolder(host: string, folder: string): Promise<string | null> {
    try {
      return (await unusableDir(resolve(folder), normalizeAddress(host))) ?? null;
    } catch (e) {
      return (e as Error).message;
    }
  }

  async join(req: JoinRequest): Promise<void> {
    this.setupError = null;
    let address: string;
    try {
      address = normalizeAddress(req.host);
    } catch {
      this.setupError = `"${req.host}" isn't a host address. Use its Tailscale name or IP, e.g. 100.82.74.117.`;
      return this.changed();
    }
    const folder = resolve(req.folder);
    const bad = await unusableDir(folder, address);
    if (bad) {
      this.setupError = bad;
      return this.changed();
    }
    this.open(address, { code: req.code.trim().toUpperCase() }, folder, folder);
  }

  /** Signs in and wires the Session; `pickedFolder` is stored with the token on welcome. */
  private open(address: string, auth: Auth, folder: string, pickedFolder?: string): void {
    this.close();
    this.address = address;
    this.folder = folder;
    this.token = "token" in auth ? auth.token : "";
    const conn = new Connection({ address, auth });
    const workspace = new GitWorkspace(address, () => this.token, folder);
    const session = new Session(conn, Session.draftFileFor(address), {
      workspace,
      host: address,
      appVersion: this.appVersion,
      checkRequires: (r) => checkRequires(r),
      recommendationsFile: Session.recommendationsFileFor(address),
    });
    this.conn = conn;
    this.session = session;
    this.unsubscribe = session.subscribe(() => this.changed());
    conn.on("welcome", (w) => {
      if (w.token) {
        this.token = w.token;
        rememberHost(address, { token: w.token, name: w.developer.name, role: w.developer.role, joinedAt: new Date().toISOString(), ...(pickedFolder ? { dir: pickedFolder } : {}) });
        session.notice(`Joined as ${w.developer.name} (${w.developer.role}). Your copy of ${w.codebase ?? "the codebase"} goes in ${folder}.`);
      }
      this.setupError = null;
      session.welcomed(w);
      if (w.app && w.app.version !== this.appVersion) this.emit("updateSource", { host: address, token: this.token });
      void this.runChecks();
    });
    conn.on("status", (s) => session.handle(s));
    conn.on("message", (m) => {
      session.handle(m);
      if (m.type === "app.available") this.emit("updateSource", { host: address, token: this.token });
    });
    conn.on("disconnected", ({ retryInMs }) => session.disconnected(retryInMs));
    conn.on("refused", (r) => {
      if (r.reason === "version_mismatch" && checkVersion(PROTOCOL_VERSION, r.hostVersion).ok === false && r.update === "client") {
        // Too old for this host: only the update is left (decision 9), from the host it's joined to.
        session.mustUpdate();
        if (this.token) this.emit("updateSource", { host: address, token: this.token });
      }
      if (r.reason === "bad_token" || r.reason === "revoked" || r.reason === "replaced") forgetHost(address);
      if (r.reason === "bad_code" || r.reason === "expired_code" || r.reason === "too_many_attempts") {
        // A failed join goes back to setup with the reason.
        this.setupError = r.message;
        this.close();
        this.changed();
        return;
      }
      session.refused(r.message);
    });
    conn.start();
    this.changed();
  }

  private close(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    this.conn?.stop();
    this.conn = null;
    this.session = null;
    this.address = null;
    this.folder = null;
    this.checks = null;
  }

  /** The checks of what the codebase needs (decisions 7, 12). */
  async runChecks(): Promise<void> {
    const requires = this.session?.getState().requires ?? {};
    this.checks = Object.keys(requires).length ? await checkRequires(requires) : [];
    this.changed();
  }

  // ---- settings (decision 8) --------------------------------------------------------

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

  /** Moves the copy to another folder: from the next command on (host 0004 decision 9). */
  async moveFolder(folder: string): Promise<string | null> {
    if (!this.address) return "Not joined to a host.";
    const target = resolve(folder);
    const bad = await unusableDir(target, this.address);
    if (bad) return bad;
    setHostDir(this.address, target);
    // Reconnect with the new folder so commands use it.
    const entry = loadConfig().hosts[this.address];
    if (entry) this.open(this.address, { token: entry.token }, target);
    return null;
  }

  leaveHost(): void {
    if (this.address) forgetHost(this.address);
    this.close();
    this.changed();
  }

  setUpdate(update: UpdateProgress): void {
    this.update = update;
    this.changed();
  }

  /** For the updater: the joined host's base URL and the token. */
  updateSourceNow(): { host: string; token: string } | null {
    return this.address && this.token ? { host: this.address, token: this.token } : null;
  }
}
