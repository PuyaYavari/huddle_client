// The app's client service (client 0004): what the terminal client's cli.ts did, for the
// desktop app. It owns the connection, the Session and the copy of the codebase, does setup
// (join with an invite, the folder, the checks) and settings, and tells the window about every
// change as a snapshot. No Electron here, so it can be tested on its own; index.ts adds the
// window, the tray, dialogs and updates.
//
// The copy (client 0004 decisions 16-18): after joining, the host's welcome says whether this is
// its own computer. If so the codebase itself is used; otherwise the developer picks a place and
// the code is cloned into <place>\<codebase> at once.
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { checkVersion, PROTOCOL_VERSION } from "@huddle/protocol";
import { configDir, forgetHost, loadConfig, normalizeAddress, rememberHost, setHostDir } from "../core/config.js";
import { Connection, type Auth } from "../core/connection.js";
import { parseInvite } from "../core/invite.js";
import { checkRequires, type ToolCheck } from "../core/requires.js";
import { Session } from "../core/session.js";
import { cloneDirFor, copyDirIn, GitWorkspace, LocalWorkspace, unusableDir } from "../core/workspace.js";
import type { CopyState, JoinRequest, Settings, Snapshot, UpdateProgress } from "../shared/api.js";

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

/** Documents\Huddle: where copies go by default, each in a folder named after its codebase (client 0004 decision 16). */
export function defaultPlace(): string {
  const docs = join(homedir(), "Documents");
  return join(existsSync(docs) ? docs : homedir(), "Huddle");
}

export class ClientService extends EventEmitter<ServiceEvents> {
  private conn: Connection | null = null;
  private session: Session | null = null;
  private address: string | null = null;
  private token = "";
  private folder: string | null = null;
  /** The copy's folder from the config (null: to be asked after the welcome). */
  private knownDir: string | null = null;
  private needFolder = false;
  private copy: CopyState = { state: "none" };
  private workspace: GitWorkspace | LocalWorkspace | null = null;
  private codebase: string | null = null;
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
    // The terminal client's default clone folder is still used if it holds a copy.
    const old = address ? cloneDirFor(address) : null;
    if (address && entry) this.open(address, { token: entry.token }, entry.dir ?? (old && existsSync(join(old, ".git")) ? old : null));
    else this.changed();
  }

  stop(): void {
    this.conn?.stop();
  }

  snapshot(): Snapshot {
    return {
      phase: !this.session ? "setup" : this.needFolder ? "folder" : "client",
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

  // ---- setup (decision 7) -----------------------------------------------------------

  parseInvite(text: string): { host: string; code: string } | null {
    return parseInvite(text);
  }

  async checkPlace(place: string): Promise<{ folder: string; error: string | null }> {
    const folder = copyDirIn(place, this.codebase);
    if (!this.address) return { folder, error: "Not joined to a host." };
    try {
      return { folder, error: (await unusableDir(folder, this.address)) ?? null };
    } catch (e) {
      return { folder, error: (e as Error).message };
    }
  }

  /** After joining: the copy goes in <place>\<codebase>, and the code comes at once (decision 16). */
  async chooseFolder(place: string): Promise<string | null> {
    if (!this.address || !this.session) return "Not joined to a host.";
    const { folder, error } = await this.checkPlace(place);
    if (error) return error;
    setHostDir(this.address, folder);
    this.needFolder = false;
    this.useCopy(folder);
    return null;
  }

  retryCopy(): void {
    if (this.workspace instanceof GitWorkspace) this.useCopy(this.workspace.dir);
  }

  /** Uses (and if needed makes) the copy in `folder`. */
  private useCopy(folder: string): void {
    if (!this.address || !this.session) return;
    const ws = new GitWorkspace(this.address, () => this.token, folder);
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

  async join(req: JoinRequest): Promise<void> {
    this.setupError = null;
    let address: string;
    try {
      address = normalizeAddress(req.host);
    } catch {
      this.setupError = `"${req.host}" isn't a host address. Use its Tailscale name or IP, e.g. 100.82.74.117.`;
      return this.changed();
    }
    this.open(address, { code: req.code.trim().toUpperCase() }, null);
  }

  /** Signs in and wires the Session; the copy is set up on the welcome (`dir`: its folder, if known). */
  private open(address: string, auth: Auth, dir: string | null): void {
    this.close();
    this.address = address;
    this.knownDir = dir;
    this.token = "token" in auth ? auth.token : "";
    const conn = new Connection({ address, auth });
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
      if (w.token) {
        this.token = w.token;
        rememberHost(address, { token: w.token, name: w.developer.name, role: w.developer.role, joinedAt: new Date().toISOString() });
        session.notice(`Joined as ${w.developer.name} (${w.developer.role}).`);
      }
      this.setupError = null;
      this.codebase = w.codebase ?? null;
      session.welcomed(w);
      // The copy, once per connection (decisions 16, 18): the codebase itself on the host's computer.
      if (w.local) {
        if (!(this.workspace instanceof LocalWorkspace) || this.workspace.dir !== w.local.codebase) {
          this.workspace = new LocalWorkspace(w.local.codebase);
          this.folder = w.local.codebase;
          this.needFolder = false;
          this.copy = { state: "local" };
          session.setWorkspace(this.workspace);
        }
      } else if (!this.workspace) {
        if (this.knownDir) this.useCopy(this.knownDir);
        else this.needFolder = true;
      }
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
    this.knownDir = null;
    this.needFolder = false;
    this.workspace = null;
    this.copy = { state: "none" };
    this.codebase = null;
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

  /** Moves the copy to <place>\<codebase> (host 0004 decision 9): the code is fetched there at once. */
  async moveFolder(place: string): Promise<string | null> {
    if (this.copy.state === "local") return "This is the host's computer: Huddle uses the codebase itself.";
    return this.chooseFolder(place);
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
