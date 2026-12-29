// Client + real host on localhost (host 0001 decision 14). Needs the host built: npm run build in ../host.
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PROTOCOL_VERSION } from "@huddle/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Host } from "../../host/server/dist/host.js";
import { Store } from "../../host/server/dist/store.js";
import { forgetHost, loadConfig, normalizeAddress, rememberHost } from "../src/core/config.js";
import { Connection } from "../src/core/connection.js";

let store: Store;
let host: Host;
let port: number;
let address: string;
const conns: Connection[] = [];

async function startHost(onPort = 0) {
  host = new Host({ store, listen: [{ host: "127.0.0.1", port: onPort }] });
  port = (await host.start())[0]!.port;
  address = `ws://127.0.0.1:${port}/ws`;
}

function connection(auth: { token: string } | { code: string }, extra: Partial<ConstructorParameters<typeof Connection>[0]> = {}) {
  const c = new Connection({ address, auth, maxRetryMs: 200, ...extra });
  conns.push(c);
  return c;
}

const once = <T>(c: Connection, event: "welcome" | "refused" | "disconnected" | "status") =>
  new Promise<T>((resolve) => c.once(event, (x: unknown) => resolve(x as T)));

beforeEach(async () => {
  store = new Store(":memory:");
  await startHost();
});

afterEach(async () => {
  for (const c of conns.splice(0)) c.stop();
  await host.stop();
  store.close();
});

describe("connection", () => {
  it("joins with a code, then signs in with the token after a reconnect", async () => {
    const { code } = store.createInvite({ name: "Adrian", role: "developer" }, new Date());
    const c = connection({ code });
    const welcomed = once<{ token?: string; developer: { name: string } }>(c, "welcome");
    c.start();
    const w = await welcomed;
    expect(w.developer.name).toBe("Adrian");
    expect(w.token).toBeTruthy();

    // The host restarts on the same port: the client comes back by itself, now with its token.
    const dropped = once(c, "disconnected");
    await host.stop();
    await dropped;
    const back = once<{ token?: string }>(c, "welcome");
    await startHost(port);
    expect((await back).token).toBeUndefined();
    expect(c.connected).toBe(true);
  });

  it("stops retrying when refused", async () => {
    const c = connection({ token: "nope" });
    const refused = once<{ reason: string }>(c, "refused");
    c.start();
    expect((await refused).reason).toBe("bad_token");
    let retried = false;
    c.on("welcome", () => (retried = true));
    await new Promise((r) => setTimeout(r, 500));
    expect(retried).toBe(false);
  });

  it("answers state queries, built-in and custom", async () => {
    const { code } = store.createInvite({ name: "Adrian", role: "developer" }, new Date());
    const c = connection({ code }, { stateHandlers: { checkout: () => ({ commit: "abc123" }) } });
    const welcomed = once(c, "welcome");
    c.start();
    await welcomed;
    expect(await host.query("Adrian", "client")).toMatchObject({ name: "huddle-client", protocol: PROTOCOL_VERSION });
    expect(await host.query("Adrian", "checkout")).toEqual({ commit: "abc123" });
    await expect(host.query("Adrian", "weather")).rejects.toThrow("can't answer");
  });

  it("makes owner requests and gets status updates", async () => {
    const { code } = store.createInvite({ name: "Puya", role: "owner" }, new Date());
    const c = connection({ code });
    const welcomed = once(c, "welcome");
    c.start();
    await welcomed;
    const reply = await c.request({ type: "invite.create", name: "Adrian", role: "developer" });
    expect(reply).toMatchObject({ type: "invite.code", developer: "Adrian" });
    await expect(c.request({ type: "developer.revoke", developer: "Nobody" })).rejects.toThrow("no developer named Nobody");

    const paused = once<{ state: string }>(c, "status");
    host.setState("paused", "usage limit");
    expect((await paused).state).toBe("paused");
  });
});

describe("config", () => {
  it("normalizes host addresses", () => {
    expect(normalizeAddress("100.64.1.2")).toBe("ws://100.64.1.2:7420/ws");
    expect(normalizeAddress("my-pc:8000")).toBe("ws://my-pc:8000/ws");
    expect(normalizeAddress("ws://my-pc.tail1234.ts.net:7420/ws")).toBe("ws://my-pc.tail1234.ts.net:7420/ws");
  });

  it("keeps tokens per host in a private file and forgets them", () => {
    process.env.HUDDLE_CLIENT_HOME = mkdtempSync(join(tmpdir(), "huddle-client-"));
    rememberHost("ws://a:7420/ws", { token: "t1", name: "Adrian", role: "developer", joinedAt: "2026-12-29T00:00:00Z" });
    rememberHost("ws://b:7420/ws", { token: "t2", name: "Adrian", role: "developer", joinedAt: "2026-12-29T00:00:00Z" });
    expect(loadConfig().defaultHost).toBe("ws://b:7420/ws");
    const file = join(process.env.HUDDLE_CLIENT_HOME, "hosts.json");
    expect(JSON.parse(readFileSync(file, "utf8")).hosts["ws://a:7420/ws"].token).toBe("t1");
    if (process.platform !== "win32") expect(statSync(file).mode & 0o077).toBe(0);
    forgetHost("ws://b:7420/ws");
    expect(loadConfig().defaultHost).toBe("ws://a:7420/ws");
  });
});
