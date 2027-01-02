// The app's link to the hub (client 0006, hub 0001 decision 8): one WebSocket to ws://hub/ws,
// signing in with the hub token (or joining with an invite code), reconnecting by itself, and
// carrying the hub's pushes (project cards, the owner's view, a new app) and requests (open a
// project, the hub owner's actions).
import { EventEmitter } from "node:events";
import { newId, parseHubMessage, PROTOCOL_VERSION, type HubClientMessage, type HubMessage, type ProjectCard, type WithoutId } from "@huddle/protocol";
import { WebSocket } from "ws";
import { CLIENT_VERSION, type Auth } from "./connection.js";

export type HubWelcome = Extract<HubMessage, { type: "hub.welcome" }>;
/** A token, an invite code, or (a phone's first sign-in) a pairing code from the person's PC app (hub 0002). */
export type HubAuth = Auth | { pair: string };
export type HubRefused = Extract<HubMessage, { type: "refused" }>;

export interface HubConnectionEvents {
  welcome: [welcome: HubWelcome];
  refused: [refused: HubRefused];
  disconnected: [info: { retryInMs: number; reason: string }];
  /** Pushes: hub.projects, hub.view, app.available. */
  message: [message: HubMessage];
}

export class HubConnection extends EventEmitter<HubConnectionEvents> {
  private ws: WebSocket | null = null;
  private stopped = false;
  private signedIn = false;
  private retries = 0;
  private lastSeen = 0;
  private pinger: NodeJS.Timeout | null = null;
  private retryTimer: NodeJS.Timeout | null = null;
  private pending = new Map<string, { resolve: (m: HubMessage) => void; reject: (e: Error) => void }>();

  constructor(
    readonly address: string,
    private auth: HubAuth,
    private readonly opts: { pingMs?: number; deadAfterMs?: number; maxRetryMs?: number; clientName?: string } = {},
  ) {
    super();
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
    this.ws?.close(1000, "app closing");
    this.ws = null;
  }

  /** A request; resolves with the hub's reply, rejects on an error reply (with its code). */
  request(message: WithoutId<HubClientMessage>): Promise<HubMessage> {
    if (!this.signedIn || this.ws?.readyState !== WebSocket.OPEN) return Promise.reject(new Error("not connected to the hub"));
    const id = newId();
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws!.send(JSON.stringify({ id, ...message }));
    });
  }

  private open(): void {
    const ws = new WebSocket(this.address, { handshakeTimeout: 10_000 });
    this.ws = ws;
    ws.on("open", () => {
      this.lastSeen = Date.now();
      const client = { name: this.opts.clientName ?? "huddle-app", version: CLIENT_VERSION };
      const first =
        "token" in this.auth
          ? { type: "hello", version: PROTOCOL_VERSION, token: this.auth.token, client }
          : "pair" in this.auth
            ? { type: "pair", version: PROTOCOL_VERSION, code: this.auth.pair, client }
            : { type: "join", version: PROTOCOL_VERSION, code: this.auth.code, client };
      ws.send(JSON.stringify({ id: newId(), ...first }));
      this.pinger = setInterval(() => this.beat(), this.opts.pingMs ?? 15_000);
    });
    ws.on("pong", () => (this.lastSeen = Date.now()));
    ws.on("ping", () => (this.lastSeen = Date.now()));
    ws.on("message", (data) => {
      this.lastSeen = Date.now();
      this.handle(data.toString());
    });
    ws.on("close", (_code, reason) => this.closed(ws, reason.toString()));
    ws.on("error", () => {
      // "close" follows and handles the retry.
    });
  }

  private beat(): void {
    if (!this.ws) return;
    if (Date.now() - this.lastSeen > (this.opts.deadAfterMs ?? 45_000)) this.ws.terminate();
    else if (this.ws.readyState === WebSocket.OPEN) this.ws.ping();
  }

  private handle(raw: string): void {
    const parsed = parseHubMessage(raw);
    if (!parsed.ok) return; // a newer hub minor version may send what this app doesn't know
    const m = parsed.message;
    if (m.type === "hub.welcome") {
      this.signedIn = true;
      this.retries = 0;
      if (m.token) this.auth = { token: m.token };
      this.emit("welcome", m);
      return;
    }
    if (m.type === "refused") {
      // The hello or join refused, or signed out later (revoked, replaced, a second window).
      this.stopped = true;
      this.failPending(new Error(m.message));
      this.emit("refused", m);
      return;
    }
    if ("replyTo" in m && m.replyTo && this.pending.has(m.replyTo)) {
      const p = this.pending.get(m.replyTo)!;
      this.pending.delete(m.replyTo);
      if (m.type === "error") p.reject(Object.assign(new Error(m.message), { code: m.code }));
      else p.resolve(m);
      return;
    }
    this.emit("message", m);
  }

  private closed(ws: WebSocket, reason: string): void {
    if (ws !== this.ws) return;
    this.cleanup();
    this.ws = null;
    if (this.stopped) return;
    const retryInMs = Math.min(1000 * 2 ** this.retries, this.opts.maxRetryMs ?? 30_000);
    this.retries++;
    this.emit("disconnected", { retryInMs, reason: reason || "connection lost" });
    this.retryTimer = setTimeout(() => this.open(), retryInMs);
  }

  private cleanup(): void {
    this.signedIn = false;
    if (this.pinger) clearInterval(this.pinger);
    this.pinger = null;
    this.failPending(new Error("disconnected from the hub"));
  }

  private failPending(e: Error): void {
    for (const p of this.pending.values()) p.reject(e);
    this.pending.clear();
  }
}

/**
 * Whether a project being set up (client 0009) has come to the point where its host runs again:
 * the structure is created (the lead writes the docs), or it's ready. The app then opens it by itself.
 */
export function setupMovedOn(before: ProjectCard | undefined, after: ProjectCard | undefined): boolean {
  return !!before?.setup && !!after && before.setup !== after.setup && (after.setup === undefined || after.setup === "writing-docs");
}

/** The picker's note when the open project is gone: cancelled while it was set up, or no longer allowed. */
export const goneNotice = (name: string, before: ProjectCard | undefined): string =>
  before?.setup ? `The setup of ${name} was cancelled.` : `You no longer have access to ${name}.`;

export const cancelledNotice = (name: string, keptFolder: string | null): string =>
  `The setup of ${name} was cancelled.${keptFolder ? ` Its folder was kept, because it holds files Huddle didn't make: ${keptFolder}` : ""}`;
