// The `ws` package on the phone: the browser's WebSocket with the few ws calls the core makes.
// Browsers answer pings themselves and never show them, so ping() reports a pong at once; a dead
// link is noticed by the browser's own close, and when the app comes back to the front (main.tsx).
type Listener = (...args: any[]) => void;

export class WebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  private readonly ws: globalThis.WebSocket;
  private readonly listeners = new Map<string, Listener[]>();

  constructor(url: string, _opts?: unknown) {
    this.ws = new globalThis.WebSocket(url);
    this.ws.onopen = () => this.emit("open");
    this.ws.onmessage = (e) => this.emit("message", typeof e.data === "string" ? e.data : String(e.data));
    this.ws.onclose = (e) => this.emit("close", e.code, e.reason ?? "");
    this.ws.onerror = () => this.emit("error", new Error("connection failed"));
  }

  get readyState(): number {
    return this.ws.readyState;
  }

  on(event: string, listener: Listener): this {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener]);
    return this;
  }

  private emit(event: string, ...args: unknown[]): void {
    for (const l of this.listeners.get(event) ?? []) l(...args);
  }

  send(data: string): void {
    this.ws.send(data);
  }

  ping(): void {
    if (this.ws.readyState === WebSocket.OPEN) queueMicrotask(() => this.emit("pong"));
  }

  close(code?: number, reason?: string): void {
    try {
      this.ws.close(code, reason);
    } catch {
      this.ws.close();
    }
  }

  terminate(): void {
    this.ws.close();
  }
}
export default WebSocket;
