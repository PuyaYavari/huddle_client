#!/usr/bin/env node
// huddle: join a host with an invite code, then answer questions on the Ink screen
// (client 0002). Owner actions are on the owner screen, over the one connection
// (one device per developer, host 0001 decision 6). Commands come with client 0003.
import { parseArgs } from "node:util";
import { render } from "ink";
import React from "react";
import { resolve } from "node:path";
import { forgetHost, loadConfig, normalizeAddress, rememberHost, setHostDir } from "./config.js";
import { Connection, type Auth } from "./connection.js";
import { cloneDirFor, GitWorkspace, unusableDir } from "./workspace.js";
import { Session } from "./session.js";
import { App } from "./ui/App.js";

const USAGE = `Usage:
  huddle join <host address> <invite code> [--dir <folder>]
                                             join a host (address: its Tailscale name or IP, optional :port);
                                             --dir: where your copy of its codebase goes (new or empty folder)
  huddle connect [host address]              connect (default: the host you joined last)
  huddle dir [host address] <folder>         move your copy of the codebase: from the next command on
                                             (move the old folder there yourself, or let it clone anew)
  huddle hosts                               hosts this computer has joined, with their folders`;

const { values, positionals } = parseArgs({ allowPositionals: true, options: { help: { type: "boolean", short: "h" }, dir: { type: "string" } } });

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** The stored host: the one given, or the default. */
function storedHost(input?: string): { address: string; token: string; dir: string } {
  const config = loadConfig();
  const address = input ? normalizeAddress(input) : config.defaultHost;
  if (!address) fail("No host joined yet. Run: huddle join <host address> <invite code>");
  const entry = config.hosts[address];
  if (!entry) fail(`Not joined to ${address}. Run: huddle join ${input ?? "<host address>"} <invite code>`);
  return { address, token: entry.token, dir: entry.dir ?? cloneDirFor(address) };
}

/** Connects and shows the screen until the user quits. */
function open(address: string, auth: Auth, dir: string, pickedDir?: string): void {
  if (!process.stdin.isTTY) fail("huddle needs an interactive terminal.");
  const conn = new Connection({ address, auth });
  let token = "token" in auth ? auth.token : "";
  // The client's own clone of the host's codebase, for the host's commands (client 0003).
  const workspace = new GitWorkspace(address, () => token, dir);
  const session = new Session(conn, Session.draftFileFor(address), { workspace, host: address });
  conn.on("welcome", (w) => {
    if (w.token) {
      token = w.token;
      rememberHost(address, { token: w.token, name: w.developer.name, role: w.developer.role, joinedAt: new Date().toISOString(), ...(pickedDir ? { dir: pickedDir } : {}) });
      session.notice(`Joined as ${w.developer.name} (${w.developer.role}). Your copy of the codebase goes in ${dir}. Next time just run: huddle connect`);
    }
    session.welcomed(w);
  });
  conn.on("status", (s) => session.handle(s));
  conn.on("message", (m) => session.handle(m));
  conn.on("disconnected", ({ retryInMs }) => session.disconnected(retryInMs));
  conn.on("refused", (r) => {
    // A duplicate connection leaves the token valid; the others make it useless.
    if (r.reason === "bad_token" || r.reason === "revoked" || r.reason === "replaced") forgetHost(address);
    session.refused(r.message);
  });
  conn.start();
  const app = render(React.createElement(App, { session, onQuit: () => conn.stop() }));
  void app.waitUntilExit().then(() => {
    conn.stop();
    process.exit(0);
  });
}

const command = positionals[0];
if (values.help || !command) {
  console.log(USAGE);
  process.exit(values.help ? 0 : 1);
}

switch (command) {
  case "join": {
    const [, address, code] = positionals;
    if (!address || !code) fail("Usage: huddle join <host address> <invite code> [--dir <folder>]");
    const normalized = normalizeAddress(address);
    const picked = values.dir ? resolve(values.dir) : undefined;
    const dir = picked ?? cloneDirFor(normalized);
    const unusable = await unusableDir(dir, normalized);
    if (unusable) fail(unusable);
    open(normalized, { code }, dir, picked);
    break;
  }
  case "connect": {
    const { address, token, dir } = storedHost(positionals[1]);
    open(address, { token }, dir);
    break;
  }
  case "dir": {
    const folder = positionals.length > 2 ? positionals[2] : positionals[1];
    if (!folder) fail("Usage: huddle dir [host address] <folder>");
    const { address } = storedHost(positionals.length > 2 ? positionals[1] : undefined);
    const dir = resolve(folder);
    const unusable = await unusableDir(dir, address);
    if (unusable) fail(unusable);
    setHostDir(address, dir);
    console.log(`Your copy of ${address}'s codebase is now ${dir} (from the next command the host asks for; restart the client if it's running).`);
    break;
  }
  case "hosts": {
    const config = loadConfig();
    const entries = Object.entries(config.hosts);
    if (entries.length === 0) console.log("No hosts joined yet.");
    for (const [address, e] of entries) {
      console.log(`${address === config.defaultHost ? "*" : " "} ${address}  as ${e.name} (${e.role}), joined ${new Date(e.joinedAt).toLocaleDateString()}`);
      console.log(`    codebase copy: ${e.dir ?? cloneDirFor(address)}`);
    }
    break;
  }
  default:
    fail(USAGE);
}
