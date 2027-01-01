// What the client remembers: the token for each host it joined, in a file in the
// user's config folder readable only by them (host 0001 decision 13).
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Role } from "@huddle/protocol";

export interface HostEntry {
  token: string;
  name: string;
  role: Role;
  joinedAt: string;
  /** The developer's copy of the host's codebase, if they picked one (`join --dir`, `huddle dir`); else cloneDirFor. */
  dir?: string;
}

/** The hub the app signs in to (client 0006): one token for every project. */
export interface HubEntry {
  /** ws://host:port/ws */
  address: string;
  token: string;
  name: string;
  /** Where new projects' copies go, each in <place>\<codebase> (product 0004 decision 12). */
  place?: string;
  /** Per project: the folder of its copy, if known. */
  projects: Record<string, { dir?: string }>;
  /** The project opened last: it opens straight away next time (decision 10). */
  last?: string;
  /** From 0.3.x: the copy of the host that became this hub, to be matched to its project after the first welcome (decision 4). */
  legacyDir?: string;
}

export interface ClientConfig {
  /** Keyed by the host's address as ws://host:port/ws. Before 0.4 (the terminal client still uses it). */
  hosts: Record<string, HostEntry>;
  /** The host `huddle connect` uses when none is given: the last one joined. */
  defaultHost?: string;
  hub?: HubEntry;
}

export function configDir(): string {
  if (process.env.HUDDLE_CLIENT_HOME) return process.env.HUDDLE_CLIENT_HOME;
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), "Huddle", "client");
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "Huddle", "client");
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "huddle", "client");
}

const file = () => join(configDir(), "hosts.json");

export function loadConfig(): ClientConfig {
  if (!existsSync(file())) return { hosts: {} };
  return JSON.parse(readFileSync(file(), "utf8")) as ClientConfig;
}

export function saveConfig(config: ClientConfig): void {
  const dir = configDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // Write a temp file and rename it, so a crash never leaves half a token file.
  const tmp = file() + ".tmp";
  writeFileSync(tmp, JSON.stringify(config, null, 2), { mode: 0o600 });
  renameSync(tmp, file());
  // On Windows the user profile folder is already private to the user; chmod is best effort.
  try {
    chmodSync(file(), 0o600);
  } catch {
    // ignore
  }
}

export function rememberHost(address: string, entry: HostEntry): void {
  const config = loadConfig();
  config.hosts[address] = entry;
  config.defaultHost = address;
  saveConfig(config);
}

/** Sets the folder of the developer's copy of a joined host's codebase. */
export function setHostDir(address: string, dir: string): void {
  const config = loadConfig();
  const entry = config.hosts[address];
  if (!entry) throw new Error(`Not joined to ${address}`);
  entry.dir = dir;
  saveConfig(config);
}

export function forgetHost(address: string): void {
  const config = loadConfig();
  delete config.hosts[address];
  if (config.defaultHost === address) config.defaultHost = Object.keys(config.hosts)[0];
  saveConfig(config);
}

/**
 * The hub entry, carried over from the 0.3.x host entry the first time (client 0006 decision 4):
 * the same address and token (hub 0001 decision 6); the old copy is matched to its project later.
 */
export function loadHub(): HubEntry | null {
  const config = loadConfig();
  if (config.hub) return config.hub;
  const address = config.defaultHost;
  const entry = address ? config.hosts[address] : undefined;
  if (!address || !entry) return null;
  config.hub = { address, token: entry.token, name: entry.name, projects: {}, ...(entry.dir ? { legacyDir: entry.dir, place: dirname(entry.dir) } : {}) };
  saveConfig(config);
  return config.hub;
}

export function saveHub(hub: HubEntry): void {
  const config = loadConfig();
  config.hub = hub;
  saveConfig(config);
}

export function updateHub(change: (hub: HubEntry) => void): HubEntry | null {
  const config = loadConfig();
  if (!config.hub) return null;
  change(config.hub);
  saveConfig(config);
  return config.hub;
}

/** Signed out of the hub (revoked, replaced, or leaving): the old host entry goes too, so it isn't carried over again. */
export function forgetHub(): void {
  const config = loadConfig();
  if (config.hub && config.hosts[config.hub.address]) delete config.hosts[config.hub.address];
  if (config.defaultHost === config.hub?.address) delete config.defaultHost;
  delete config.hub;
  saveConfig(config);
}

/** ws://host:port/ws and a project → ws://host:port/p/<id>/ws (hub 0001 decision 10). */
export function projectAddress(hubAddress: string, path: string): string {
  const u = new URL(hubAddress);
  u.pathname = path;
  return u.toString();
}

export const DEFAULT_PORT = 7420;

/** "100.1.2.3", "my-pc:7420", "my-pc.tailnet.ts.net" or a full ws:// URL → ws://host:port/ws. */
export function normalizeAddress(input: string): string {
  let s = input.trim();
  if (!/^wss?:\/\//i.test(s)) s = `ws://${s}`;
  const url = new URL(s);
  if (!url.port) url.port = String(DEFAULT_PORT);
  url.pathname = "/ws";
  url.search = "";
  url.hash = "";
  return url.toString();
}
