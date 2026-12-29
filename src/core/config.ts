// What the client remembers: the token for each host it joined, in a file in the
// user's config folder readable only by them (host 0001 decision 13).
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { Role } from "@huddle/protocol";

export interface HostEntry {
  token: string;
  name: string;
  role: Role;
  joinedAt: string;
  /** The developer's copy of the host's codebase, if they picked one (`join --dir`, `huddle dir`); else cloneDirFor. */
  dir?: string;
}

export interface ClientConfig {
  /** Keyed by the host's address as ws://host:port/ws. */
  hosts: Record<string, HostEntry>;
  /** The host `huddle connect` uses when none is given: the last one joined. */
  defaultHost?: string;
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
