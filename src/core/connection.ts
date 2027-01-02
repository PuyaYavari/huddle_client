// The client's link to a host (client feature 0001; decisions in host 0001): one
// WebSocket, reconnecting by itself, pinging every 15 s and giving up on a silent
// host after 45 s, and answering the host's state queries.
import { EventEmitter } from "node:events";
import { platform } from "node:os";
import {
  newId,
  parseHostMessage,
  PROTOCOL_VERSION,
  type HostMessage,
  type WithoutId,
  type ClientMessage,
} from "@huddle/protocol";
import { WebSocket } from "ws";

export const CLIENT_VERSION = "0.7.0";

export type Auth = { token: string } | { code: string };
type Welcome = Extract<HostMessage, { type: "welcome" }>;
type Status = Extract<HostMessage, { type: "status" }>;
type Refused = Extract<HostMessage, { type: "refused" }>;

export interface ConnectionEvents {
  /** Signed in (first time or after a reconnect). */
  welcome: [welcome: Welcome];
  status: [status: Status];
  /** The host refused; the connection won't retry. */
  refused: [refused: Refused];
  /** The link dropped; it retries in `retryInMs`. */
  disconnected: [info: { retryInMs: number; reason: string; status?: number }];
  /** Any other message from the host, for later features. */
  message: [message: HostMessage];
}

export interface ConnectionOptions {
  /** ws://host:port/ws */
  address: string;
  auth: Auth;
  pingMs?: number;
  deadAfterMs?: number;
  maxRetryMs?: number;
  /** Headers for the WebSocket upgrade: behind the hub, `Authorization: Bearer <hub token>` (client 0006). */
  headers?: Record<string, string>;
  /** The address for each attempt, e.g. with a fresh single-use ticket (a browser can't send headers; hub 0002). */
  resolveAddress?: () => Promise<string>;
  /** Answers to the host's state queries; "client" is built in. */
  stateHandlers?: Record<string, () => Promise<Record<string, unknown>> | Record<string, unknown>>;
}

export class Connection extends EventEmitter<ConnectionEvents> {
  private readonly opts: Required<Omit<ConnectionOptions, "auth" | "stateHandlers" | "headers" | "resolveAddress">>;
  private readonly resolveAddress: (() => Promise<string>) | undefined;
  private readonly headers: Record<string, string> | undefined;
  /** The HTTP status when the upgrade itself was refused (the hub: 401, 403, 404, 503). */
  private httpStatus: number | undefined;
  private auth: Auth;
  private readonly stateHandlers: NonNullable<ConnectionOptions["stateHandlers"]>;
  private ws: WebSocket | null = null;
  private stopped = false;
  private signedIn = false;
  private retries = 0;
  private lastSeen = 0;
  private pinger: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private pending = new Map<string, { resolve: (m: HostMessage) => void; reject: (e: Error) => void }>();

  constructor(options: ConnectionOptions) {
    super();
    this.auth = options.auth;
    this.headers = options.headers;
    this.resolveAddress = options.resolveAddress;
    this.opts = {
      address: options.address,
      pingMs: options.pingMs ?? 15_000,
      deadAfterMs: options.deadAfterMs ?? 45_000,
      maxRetryMs: options.maxRetryMs ?? 30_000,
    };
    this.stateHandlers = {
      client: () => ({
        name: "huddle-client",
        version: CLIENT_VERSION,
        protocol: PROTOCOL_VERSION,
        platform: platform(),
        node: typeof process !== "undefined" && process.version ? process.version : "browser",
      }),
      ...options.stateHandlers,
    };
  }

  get connected(): boolean {
    return this.signedIn;
  }

  start(): void {
    this.stopped = false;
    this.open();
  }

  stop(): void {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.cleanup();
    this.ws?.close(1000, "client closing");
    this.ws = null;
  }

  /** Sends a request and resolves with the host's reply (or rejects on an error reply). */
  request(message: WithoutId<ClientMessage>): Promise<HostMessage> {
    if (!this.signedIn) return Promise.reject(new Error("not connected"));
    const id = newId();
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.send({ id, ...message } as ClientMessage);
    });
  }

  send(message: ClientMessage | WithoutId<ClientMessage>): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ id: newId(), ...message }));
  }

  private open(): void {
    if (!this.resolveAddress) return this.openAt(this.opts.address);
    this.resolveAddress().then(
      (address) => {
        if (!this.stopped) this.openAt(address);
      },
      (e: Error) => {
        // Couldn't get an address (the hub is away): retry like a dropped connection.
        if (this.stopped) return;
        const retryInMs = Math.min(1000 * 2 ** this.retries, this.opts.maxRetryMs);
        this.retries++;
        this.emit("disconnected", { retryInMs, reason: e.message });
        this.retryTimer = setTimeout(() => this.open(), retryInMs);
      },
    );
  }

  private openAt(address: string): void {
    const ws = new WebSocket(address, { handshakeTimeout: 10_000, ...(this.headers ? { headers: this.headers } : {}) });
    this.ws = ws;
    this.httpStatus = undefined;
    ws.on("open", () => {
      this.lastSeen = Date.now();
      const client = { name: "huddle-client", version: CLIENT_VERSION };
      if ("token" in this.auth) this.send({ type: "hello", version: PROTOCOL_VERSION, token: this.auth.token, client });
      else this.send({ type: "join", version: PROTOCOL_VERSION, code: this.auth.code, client });
      this.pinger = setInterval(() => this.beat(), this.opts.pingMs);
    });
    ws.on("pong", () => (this.lastSeen = Date.now()));
    ws.on("ping", () => (this.lastSeen = Date.now()));
    ws.on("message", (data) => {
      this.lastSeen = Date.now();
      this.handle(data.toString());
    });
    ws.on("close", (_code, reason) => this.closed(ws, reason.toString()));
    ws.on("error", (e) => {
      // "close" follows and handles the retry.
      const status = /Unexpected server response: (\d+)/.exec(e.message)?.[1];
      if (status) this.httpStatus = Number(status);
    });
  }

  private beat(): void {
    if (!this.ws) return;
    if (Date.now() - this.lastSeen > this.opts.deadAfterMs) {
      this.ws.terminate(); // close → reconnect
    } else if (this.ws.readyState === WebSocket.OPEN) {
      this.ws.ping();
    }
  }

  private handle(raw: string): void {
    const parsed = parseHostMessage(raw);
    if (!parsed.ok) return; // a newer host minor version may send what this client doesn't know
    const m = parsed.message;
    switch (m.type) {
      case "welcome":
        this.signedIn = true;
        this.retries = 0;
        // After a join, sign in with the token from now on.
        if (m.token) this.auth = { token: m.token };
        this.emit("welcome", m);
        return;
      case "refused":
        this.stopped = true;
        this.failPending(new Error(m.message));
        this.emit("refused", m);
        return;
      case "status":
        this.emit("status", m);
        return;
      case "state.query":
        void this.answerQuery(m);
        return;
    }
    if ("replyTo" in m && m.replyTo && this.pending.has(m.replyTo)) {
      const p = this.pending.get(m.replyTo)!;
      this.pending.delete(m.replyTo);
      if (m.type === "error") p.reject(new Error(m.message));
      else p.resolve(m);
      return;
    }
    this.emit("message", m);
  }

  private async answerQuery(q: Extract<HostMessage, { type: "state.query" }>): Promise<void> {
    const handler = this.stateHandlers[q.what];
    if (!handler) return this.send({ type: "state.reply", replyTo: q.id, error: `this client can't answer "${q.what}"` });
    try {
      this.send({ type: "state.reply", replyTo: q.id, state: await handler() });
    } catch (e) {
      this.send({ type: "state.reply", replyTo: q.id, error: (e as Error).message.slice(0, 500) });
    }
  }

  private closed(ws: WebSocket, reason: string): void {
    if (ws !== this.ws) return;
    this.cleanup();
    this.ws = null;
    if (this.stopped) return;
    // 1 s, 2 s, 4 s … up to 30 s between attempts.
    const retryInMs = Math.min(1000 * 2 ** this.retries, this.opts.maxRetryMs);
    this.retries++;
    this.emit("disconnected", { retryInMs, reason: reason || "connection lost", ...(this.httpStatus ? { status: this.httpStatus } : {}) });
    this.retryTimer = setTimeout(() => this.open(), retryInMs);
  }

  private cleanup(): void {
    this.signedIn = false;
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
    this.failPending(new Error("disconnected"));
  }

  private failPending(e: Error): void {
    for (const p of this.pending.values()) p.reject(e);
    this.pending.clear();
  }
}
