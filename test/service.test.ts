// The app's service against a real hub with two projects whose hosts run in this process (client
// 0006): joining the hub, the picker's cards, opening a project through the hub, the place asked
// once and used for the next project, switching back, the carry-over from a 0.3.x config, and
// losing access while a project is open. Needs the host and the hub built (npm run build / tsc).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { Desk } from "../../host/server/dist/desk.js";
import { Host } from "../../host/server/dist/host.js";
import { Store } from "../../host/server/dist/store.js";
import { Hub } from "../../hub/dist/hub.js";
import { InProcessProject } from "../../hub/dist/inprocess.js";
import { HubStore } from "../../hub/dist/store.js";
import { loadConfig } from "../src/core/config.js";
import { Session } from "../src/core/session.js";
import { ClientService } from "../src/main/service.js";

const tmp = (p: string) => mkdtempSync(join(tmpdir(), `huddle-svc-${p}-`));
const g = (cwd: string, ...args: string[]) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();

function codebase(name: string): string {
  const dir = join(tmp("code"), name);
  mkdirSync(dir);
  g(dir, "init", "-q", "-b", "master");
  writeFileSync(join(dir, "README.md"), `# ${name}\n`);
  g(dir, "add", ".");
  g(dir, "commit", "-qm", "one");
  g(dir, "remote", "add", "origin", "https://example.invalid/x.git");
  return dir;
}

async function until(cond: () => boolean, ms = 15_000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error("timed out waiting");
    await new Promise((r) => setTimeout(r, 30));
  }
}

let hub: Hub;
let store: HubStore;
let port: number;
let address: string;
const services: ClientService[] = [];
const hosts: Record<string, { store: Store; desk: Desk }> = {};
/** Projects whose host can't start (it can't listen). */
const failing = new Set<string>();

beforeEach(async () => {
  process.env.HUDDLE_CLIENT_HOME = tmp("config");
  const dataDir = tmp("hub");
  store = new HubStore(join(dataDir, "hub.db"));
  const now = new Date();
  for (const [id, name] of [["game", "Game"], ["tool", "Tool"]] as const) store.addProject({ id, name, root: codebase(name), dataDir: tmp(id) }, now);
  hub = new Hub({
    store,
    dataDir,
    listen: [{ host: "127.0.0.1", port: 0 }],
    hostCli: "unused",
    lead: false,
    pushDelayMs: 20,
    // Everyone here is "another computer", so copies are made (the hub's own computer uses the codebase itself).
    isLocal: () => false,
    processFactory: (project, opts) =>
      new InProcessProject(project, opts, (hubKey) => {
        const hstore = new Store(":memory:");
        const desk = new Desk({ store: hstore, codebase: project.root });
        hosts[project.id] = { store: hstore, desk };
        return new Host({ store: hstore, listen: [{ host: "127.0.0.1", port: failing.has(project.id) ? 70_000 : 0 }], codebase: project.root, desk, hubKey });
      }),
  });
  port = (await hub.start())[0]!.port;
  address = `ws://127.0.0.1:${port}/ws`;
});

afterEach(async () => {
  for (const s of services.splice(0)) s.stop();
  await hub.stop();
});

function service(): ClientService {
  const s = new ClientService("0.4.0");
  services.push(s);
  return s;
}

function invite(name: string, grants: { projectId: string; role: "owner" | "developer" }[], hubOwner = false) {
  return store.createInvite({ name, grants, hubOwner }, new Date()).code;
}

describe("the app's service with the hub (client 0006)", () => {
  it("joins, opens a project through the hub, asks the place once and uses it for the next project", async () => {
    const s = service();
    await s.join({ host: `127.0.0.1:${port}`, code: invite("Adrian", [{ projectId: "game", role: "developer" }, { projectId: "tool", role: "owner" }]) });
    await until(() => s.snapshot().phase === "picker" && s.snapshot().hub!.connection === "connected");
    expect(s.snapshot().hub!.projects.map((p) => [p.id, p.role, p.state])).toEqual([
      ["game", "developer", "asleep"],
      ["tool", "owner", "asleep"],
    ]);
    expect(loadConfig().hub).toMatchObject({ address, name: "Adrian" });

    await s.openProject("game");
    await until(() => s.snapshot().phase === "folder");
    expect(s.snapshot().session!.me).toEqual({ name: "Adrian", role: "developer" });
    expect(s.snapshot().host).toBe(`ws://127.0.0.1:${port}/p/game/ws`);
    const place = tmp("place");
    expect(await s.chooseFolder(place)).toBeNull();
    await until(() => s.snapshot().copy.state === "ready");
    expect(existsSync(join(place, "Game", "README.md"))).toBe(true);
    expect(g(join(place, "Game"), "remote", "get-url", "origin")).toBe(`http://127.0.0.1:${port}/p/game/git/root`);
    await until(() => s.snapshot().hub!.projects.find((p) => p.id === "game")!.state === "running");

    // The next project goes into the same place without asking.
    await s.openProject("tool");
    await until(() => s.snapshot().phase === "client" && s.snapshot().copy.state === "ready");
    expect(s.snapshot().folder).toBe(join(place, "Tool"));
    expect(s.snapshot().session!.me).toEqual({ name: "Adrian", role: "owner" });
    expect(loadConfig().hub).toMatchObject({ place, last: "tool", projects: { game: { dir: join(place, "Game") }, tool: { dir: join(place, "Tool") } } });

    // Back to the first: its copy is used as it is.
    await s.openProject("game");
    await until(() => s.snapshot().phase === "client" && s.snapshot().copy.state === "ready");
    expect(s.snapshot().folder).toBe(join(place, "Game"));

    // The picker closes the project; the next start opens the last one straight away.
    s.showPicker();
    expect(s.snapshot().phase).toBe("picker");
    s.stop();
    const again = service();
    again.start();
    await until(() => again.snapshot().phase === "client");
    expect(again.snapshot().hub!.current).toBe("game");
  }, 40_000);

  it("carries a 0.3.x config over: same token, the old copy and drafts go to the project, which opens", async () => {
    // A 0.3.x app joined the host that became this hub (adopted: same token).
    const code = invite("Adrian", [{ projectId: "game", role: "developer" }]);
    const r = store.redeemInvite(code, "laptop", new Date());
    if (!r.ok) throw new Error(r.message);
    const legacy = join(tmp("old"), "Game");
    mkdirSync(legacy);
    g(legacy, "init", "-q", "-b", "master");
    g(legacy, "remote", "add", "origin", `http://127.0.0.1:${port}/git/root`);
    const home = process.env.HUDDLE_CLIENT_HOME!;
    writeFileSync(
      join(home, "hosts.json"),
      JSON.stringify({ hosts: { [address]: { token: r.token, name: "Adrian", role: "developer", joinedAt: "2026-12-30T00:00:00Z", dir: legacy } }, defaultHost: address }),
    );
    const drafts = Session.draftFileFor(address);
    mkdirSync(join(home, "drafts"), { recursive: true });
    writeFileSync(drafts, JSON.stringify({ batchId: 3, drafts: { 7: { kind: "pass" } } }));

    const s = service();
    s.start();
    await until(() => !!loadConfig().hub?.projects.game?.dir);
    expect(loadConfig().hub).toMatchObject({ address, token: r.token, place: join(legacy, ".."), projects: { game: { dir: legacy } } });
    expect(loadConfig().hub!.legacyDir).toBeUndefined();
    expect(g(legacy, "remote", "get-url", "origin")).toBe(`http://127.0.0.1:${port}/p/game/git/root`);
    expect(existsSync(Session.draftFileFor(`ws://127.0.0.1:${port}/p/game/ws`))).toBe(true);
    await until(() => s.snapshot().hub!.drafts.includes("game"));
    // The carried-over project was the last one used: it opens without the picker.
    expect(loadConfig().hub!.last).toBe("game");
    await until(() => s.snapshot().phase === "client");
    expect(s.snapshot().hub!.current).toBe("game");
  }, 30_000);

  it("goes back to the picker when access is removed while a project is open", async () => {
    const dev = service();
    await dev.join({ host: `127.0.0.1:${port}`, code: invite("Adrian", [{ projectId: "game", role: "developer" }]) });
    await until(() => dev.snapshot().phase === "picker" && dev.snapshot().hub!.connection === "connected");
    await dev.openProject("game");
    await until(() => dev.snapshot().phase === "folder");

    const owner = service();
    await owner.join({ host: `127.0.0.1:${port}`, code: invite("Puya", [], true) });
    await until(() => owner.snapshot().hub?.view !== null && owner.snapshot().hub?.view !== undefined);
    const adrian = owner.snapshot().hub!.view!.people.find((p) => p.name === "Adrian")!;
    expect(await owner.hubRequest({ type: "hub.access.set", personId: adrian.id, projectId: "game", role: null })).toMatchObject({ type: "ok" });
    await until(() => dev.snapshot().phase === "picker");
    expect(dev.snapshot().hub!.notice).toBe("You no longer have access to Game.");
    expect(dev.snapshot().hub!.projects).toEqual([]);
  }, 30_000);

  it("shows why a project couldn't open, and opens it again when asked", async () => {
    failing.add("game");
    const s = service();
    await s.join({ host: `127.0.0.1:${port}`, code: invite("Adrian", [{ projectId: "game", role: "developer" }]) });
    await until(() => s.snapshot().hub?.connection === "connected");
    await s.openProject("game");
    await until(() => !!s.snapshot().starting?.error);
    expect(s.snapshot().phase).toBe("starting");
    expect(s.snapshot().starting).toMatchObject({ projectId: "game", name: "Game", error: "Game failed to start" });
    // Fixed at the hub: the hub owner starts it, then Try again opens it.
    failing.delete("game");
    await hub.process("game")!.ensureRunning(true);
    await s.openProject("game");
    await until(() => s.snapshot().phase === "folder");
  }, 30_000);
});

describe("the PC and the phone (client 0007)", () => {
  it("pairs a phone, shows 'in use on your phone' with what waits for the PC, and takes it back with Use here", async () => {
    const s = service();
    await s.join({ host: `127.0.0.1:${port}`, code: invite("Adrian", [{ projectId: "game", role: "developer" }]) });
    await until(() => s.snapshot().hub?.connection === "connected");
    expect(s.snapshot().hub!.devices.map((d) => [d.kind, d.online])).toEqual([["pc", true]]);
    await s.openProject("game");
    await until(() => s.snapshot().phase === "folder");

    const pair = await s.pairPhone();
    if ("error" in pair) throw new Error(pair.error);
    expect(pair.code).toBeTruthy();
    // The phone pairs: the PC's connection goes to it.
    const phone = new WebSocket(address);
    await new Promise((r) => phone.once("open", r));
    phone.send(JSON.stringify({ id: "p1", type: "pair", version: "2.1", code: pair.code, client: { name: "Pixel", version: "0.5.0" } }));
    await until(() => s.snapshot().hub?.elsewhere === "phone");
    expect(s.snapshot().session).toBeNull();
    expect(s.snapshot().hub!.current).toBe("game");
    // What waits for this PC comes from the hub without taking the connection back.
    const item = { kind: "question" as const, title: "Try it", reason: "run the game", since: new Date().toISOString(), yours: true };
    (hub.process("game") as InProcessProject).host!.setWaitingForPc(() => [item, item]);
    await until(() => (s.snapshot().hub!.pcWaiting ?? []).length > 0, 25_000);
    expect(s.snapshot().hub!.pcWaiting).toEqual([{ projectId: "game", name: "Game", count: 2 }]);

    const phoneClosed = new Promise((r) => phone.once("close", r));
    s.useHere();
    await phoneClosed;
    await until(() => s.snapshot().hub?.connection === "connected" && s.snapshot().phase === "folder");
    expect(s.snapshot().hub!.elsewhere).toBeUndefined();
    expect(s.snapshot().hub!.current).toBe("game");
    expect(s.snapshot().hub!.devices.map((d) => d.kind)).toEqual(["pc", "phone"]);

    expect(await s.removeDevice("phone")).toBeNull();
    await until(() => s.snapshot().hub!.devices.length === 1);
  }, 40_000);
});
