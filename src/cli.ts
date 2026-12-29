#!/usr/bin/env node
// huddle: join a host with an invite code and stay connected. Owner actions are typed
// into the connected session, over its one connection (one device per developer, host
// 0001 decision 6). The question screens come with client 0002, commands with client 0003.
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";
import type { HostMessage, Role } from "@huddle/protocol";
import { forgetHost, loadConfig, normalizeAddress, rememberHost } from "./config.js";
import { Connection, type Auth } from "./connection.js";

const USAGE = `Usage:
  huddle join <host address> <invite code>   join a host (address: its Tailscale name or IP, optional :port)
  huddle connect [host address]              connect and stay connected (default: the host you joined last)
  huddle hosts                               hosts this computer has joined
While connected, type "help" for what you can do.`;

const SESSION_HELP = `  status                      the host's state and who is online
  invite <name> [--owner]     (owner) an invite code for a new developer
  invite --for <name>         (owner) an invite code for a developer's new device
  revoke <name>               (owner) cut a developer off
  developers                  (owner) list developers
  quit                        disconnect`;

const { values, positionals } = parseArgs({ allowPositionals: true, options: { help: { type: "boolean", short: "h" } } });

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const time = () => new Date().toLocaleTimeString();

type StatusBody = { state: string; reason?: string; online: { name: string; role: Role }[] };

function describeStatus(s: StatusBody): string {
  const state = s.state === "running" ? "running" : s.state === "paused" ? `paused${s.reason ? ` (${s.reason})` : ""}` : "shutting down";
  const online = s.online.map((d) => (d.role === "owner" ? `${d.name} (owner)` : d.name)).join(", ") || "nobody";
  return `host ${state} | online: ${online}`;
}

/** The stored host: the one given, or the default. */
function storedHost(input?: string): { address: string; token: string } {
  const config = loadConfig();
  const address = input ? normalizeAddress(input) : config.defaultHost;
  if (!address) fail("No host joined yet. Run: huddle join <host address> <invite code>");
  const entry = config.hosts[address];
  if (!entry) fail(`Not joined to ${address}. Run: huddle join ${input ?? "<host address>"} <invite code>`);
  return { address, token: entry.token };
}

function showReply(m: HostMessage): void {
  switch (m.type) {
    case "invite.code":
      console.log(`Invite code for ${m.developer}${m.newDevice ? " (new device)" : ""}: ${m.code}`);
      console.log(`Single use; expires ${new Date(m.expiresAt).toLocaleString()}.`);
      console.log(`They run: huddle join <this host's Tailscale address> ${m.code}`);
      return;
    case "developers":
      for (const d of m.developers) {
        const seen = d.online ? "online" : d.lastSeenAt ? `last seen ${new Date(d.lastSeenAt).toLocaleString()}` : "never connected";
        console.log(`  ${d.name}  ${d.role}  ${d.revoked ? "revoked" : seen}`);
      }
      return;
    case "ok":
      console.log("Done.");
      return;
  }
}

/** Turns a typed line into a request, or handles it locally. */
function sessionCommand(line: string, conn: Connection, lastStatus: () => StatusBody | null): void {
  const words = line.trim().split(/\s+/).filter(Boolean);
  const [cmd, ...rest] = words;
  if (!cmd) return;
  let request: Parameters<Connection["request"]>[0] | null = null;
  switch (cmd.toLowerCase()) {
    case "help":
      console.log(SESSION_HELP);
      return;
    case "quit":
    case "exit":
      conn.stop();
      process.exit(0);
    case "status": {
      const s = lastStatus();
      console.log(s ? describeStatus(s) : "Not connected.");
      return;
    }
    case "invite": {
      const forIdx = rest.indexOf("--for");
      if (forIdx >= 0) {
        const name = rest[forIdx + 1];
        if (!name) return void console.log("Usage: invite --for <name>");
        request = { type: "invite.create", forDeveloper: name };
      } else {
        const name = rest.filter((w) => w !== "--owner").join(" ");
        if (!name) return void console.log("Usage: invite <name> [--owner]");
        request = { type: "invite.create", name, role: rest.includes("--owner") ? "owner" : "developer" };
      }
      break;
    }
    case "revoke": {
      const name = rest.join(" ");
      if (!name) return void console.log("Usage: revoke <name>");
      request = { type: "developer.revoke", developer: name };
      break;
    }
    case "developers":
      request = { type: "developers.list" };
      break;
    default:
      console.log(`Unknown command "${cmd}". Type "help".`);
      return;
  }
  conn.request(request).then(showReply, (e: Error) => console.log(`Couldn't: ${e.message}`));
}

/** Connects and keeps the connection until "quit" or Ctrl+C. */
function stayConnected(address: string, auth: Auth): void {
  const conn = new Connection({ address, auth });
  let everConnected = false;
  let status: StatusBody | null = null;
  conn.on("welcome", (w) => {
    if (w.token) {
      rememberHost(address, { token: w.token, name: w.developer.name, role: w.developer.role, joinedAt: new Date().toISOString() });
      console.log(`Joined ${address} as ${w.developer.name} (${w.developer.role}). Next time just run: huddle connect`);
    }
    status = w.status;
    console.log(`[${time()}] ${everConnected ? "Reconnected" : "Connected"} as ${w.developer.name} | ${describeStatus(w.status)}`);
    if (!everConnected) console.log('Type "help" for what you can do.');
    everConnected = true;
  });
  conn.on("status", (s) => {
    status = s;
    console.log(`[${time()}] ${describeStatus(s)}`);
  });
  conn.on("disconnected", ({ retryInMs }) => {
    status = null;
    // Host off means work stops (product decision 15); keep trying until it's back.
    console.log(`[${time()}] Host unreachable; retrying in ${Math.round(retryInMs / 1000)} s`);
  });
  conn.on("refused", (r) => {
    // A duplicate connection leaves the token valid; the others make it useless.
    if (r.reason === "bad_token" || r.reason === "revoked" || r.reason === "replaced") forgetHost(address);
    fail(`[${time()}] Refused: ${r.message}`);
  });
  conn.start();
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => sessionCommand(line, conn, () => status));
  rl.on("close", () => {
    // stdin ended (e.g. not a terminal): stay connected until Ctrl+C.
  });
  process.on("SIGINT", () => {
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
    if (!address || !code) fail("Usage: huddle join <host address> <invite code>");
    stayConnected(normalizeAddress(address), { code });
    break;
  }
  case "connect": {
    const { address, token } = storedHost(positionals[1]);
    stayConnected(address, { token });
    break;
  }
  case "hosts": {
    const config = loadConfig();
    const entries = Object.entries(config.hosts);
    if (entries.length === 0) console.log("No hosts joined yet.");
    for (const [address, e] of entries) {
      console.log(`${address === config.defaultHost ? "*" : " "} ${address}  as ${e.name} (${e.role}), joined ${new Date(e.joinedAt).toLocaleDateString()}`);
    }
    break;
  }
  default:
    fail(USAGE);
}
