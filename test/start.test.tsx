// @vitest-environment jsdom
// Client 0009: starting a project: the form, the setup conversation with quick replies, the setup
// card, the creation's steps, the badge in the picker and "Publish to GitHub", rendered against a
// real Session and a scripted hub.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { HostMessage, HubMessage, HubView, ProjectCard, SetupCard } from "@huddle/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { Session } from "../src/core/session.js";
import { App } from "../src/renderer/src/App.js";
import type { HuddleApi, Snapshot } from "../src/shared/api.js";
import { FakeTransport, FakeWorkspace, MemoryAllowList, tick } from "./fakes.js";

type ViewProject = HubView["projects"][number];
type Reply = HubMessage | { error: string };
const now = new Date().toISOString();
const CARD: SetupCard = {
  goal: "A daily puzzle game",
  users: "Commuters",
  layout: "multi",
  projects: [
    { name: "Backend", folder: "backend", role: "The API", stack: "Kotlin" },
    { name: "App", folder: "app", role: "The phone app", stack: "" },
  ],
  decisions: ["Android first"],
  undecided: ["Accounts"],
};
const GITHUB = { account: "alice", visibility: "private" as const, root: "Game_Root", repos: { backend: "game_backend", app: "game_app" } };

const project = (extra: Partial<ViewProject> = {}): ViewProject => ({ id: "game", name: "Game", root: "D:\\Proj\\Game", state: "running", idleMinutes: 120, alwaysOn: false, settings: { builder: true }, startedAt: null, error: null, connected: [], waitingFor: [], ...extra });
const cardOf = (setup?: ProjectCard["setup"]): ProjectCard => ({ id: "game", name: "Game", role: "owner", state: "running", waiting: 0, ...(setup ? { setup } : {}) });

const topic = { id: 7, subject: "Set up Game", feature: null, startedBy: "owner" as const, why: null, createdAt: now, lastAt: now };
type Msg = Extract<HostMessage, { type: "topic" }>["messages"][number];
type SetupOf = Extract<HostMessage, { type: "setup" }>["setup"];

/** The app on a snapshot the test changes, with a scripted hub; `talk` opens the project with this setup. */
async function open(o: { card?: ProjectCard; view?: Partial<ViewProject>; local?: boolean; phone?: boolean; current?: boolean; hubOwner?: boolean; paused?: HubView["paused"]; talk?: { messages: Msg[]; setup: SetupOf }; hub?: (m: { type: string } & Record<string, unknown>) => Reply | undefined }) {
  const calls: { name: string; args: unknown[] }[] = [];
  const listeners = new Set<(s: Snapshot) => void>();
  const t = new FakeTransport();
  let session: Session | null = null;
  if (o.talk) {
    const talk = o.talk;
    t.reply = (m) => {
      if (m.type === "setup.get") return { type: "setup", id: "1", replyTo: "x", setup: talk.setup };
      if (m.type === "planning.topic") return { type: "topic", id: "2", replyTo: "x", topic, messages: talk.messages, proposals: [], leadWorking: false };
      return { type: "ok", id: "r", replyTo: "x" };
    };
    session = new Session(t, null, { workspace: new FakeWorkspace(), host: "ws://h/ws", allowList: new MemoryAllowList(), appVersion: "0.7.0" });
    session.welcomed({ type: "welcome", id: "w", replyTo: "h", developer: { name: "Alice", role: "owner" }, status: { state: "running", online: [] }, restore: {} });
  }
  let snap: Snapshot = {
    phase: session ? "client" : o.current ? "starting" : "picker",
    platform: o.phone ? "phone" : "pc",
    phone: o.phone ? { lock: "open", error: null, notifications: "granted", installed: true, open: null } : null,
    hub: {
      address: "ws://100.1.2.3:7420/ws",
      connection: "connected",
      person: { id: 1, name: "Alice", hubOwner: o.hubOwner ?? true },
      projects: o.card ? [o.card] : [],
      drafts: [],
      view: (o.hubOwner ?? true) ? { projects: [project({ ...(o.card?.setup ? { setup: o.card.setup } : {}), ...o.view })], people: [], access: [], usage: [], paused: o.paused ?? null } : null,
      local: o.local ?? true,
      current: o.current || session ? "game" : null,
      notice: null,
      newApp: null,
      devices: [],
      phones: null,
    },
    starting: null,
    mustUpdate: false,
    appVersion: "0.7.0",
    host: null,
    folder: null,
    copy: { state: "none" },
    session: null,
    settings: { startWithWindows: false, theme: "system" },
    update: { state: "idle" },
    checks: null,
    setupError: null,
  };
  const now_ = (): Snapshot => ({ ...snap, session: session?.getState() ?? null });
  const push = () => listeners.forEach((l) => l(now_()));
  session?.subscribe(push);
  const api = new Proxy({} as HuddleApi, {
    get: (_t, name: string) => async (...args: unknown[]) => {
      calls.push({ name, args });
      if (name === "snapshot") return now_();
      if (name === "hubRequest") {
        const m = args[0] as { type: string } & Record<string, unknown>;
        const r = o.hub?.(m);
        if (r) return r;
        if (m.type === "hub.github") return { type: "hub.github", id: "g", replyTo: "x", ready: true, reason: null, accounts: ["alice", "acme"] };
        if (m.type === "hub.setup.check") return { type: "hub.setup.checked", id: "c", replyTo: "x", root: (m.root as string) ?? `D:\\Proj\\${m.name as string}`, problem: m.root === "D:\\Full" ? "That folder isn't empty." : null };
        return { type: "ok", id: "o", replyTo: "x" };
      }
      if (name === "pickFolder") return "D:\\Full";
      if (session && ["loadSetup", "showSetup", "confirmSetup", "sendTopic"].includes(name)) return (session as unknown as Record<string, (...a: unknown[]) => unknown>)[name]!(...args);
      return undefined;
    },
  });
  // onSnapshot answers at once with its unsubscribe, not with a promise.
  const withEvents = new Proxy(api, { get: (target, name: string) => (name === "onSnapshot" ? (l: (s: Snapshot) => void) => (listeners.add(l), () => listeners.delete(l)) : (target as unknown as Record<string, unknown>)[name]) });
  (window as unknown as { huddle: HuddleApi }).huddle = withEvents;
  render(<App />);
  await act(() => tick(20));
  const asked = (type: string) => calls.filter((c) => c.name === "hubRequest" && (c.args[0] as { type: string }).type === type).map((c) => c.args[0]);
  const change = async (card: ProjectCard, view: Partial<ViewProject> = {}) => {
    snap = { ...snap, hub: { ...snap.hub!, projects: [card], view: { ...snap.hub!.view!, projects: [project({ ...(card.setup ? { setup: card.setup } : {}), ...view })] } } };
    await act(async () => push());
  };
  return { calls, asked, t, session: session!, change };
}

const msg = (id: number, from: "lead" | "owner", text: string, quickReplies?: string[]): Msg => ({ id, topicId: 7, from, text, at: now, ...(quickReplies ? { quickReplies } : {}) });
const setupOf = (...cards: SetupOf["cards"]): SetupOf => ({ name: "Game", topicId: 7, state: "discussing", cards });
const shown = (id: number, state: "shown" | "replaced", afterMessage: number, card = CARD) => ({ id, card, state, at: now, afterMessage });
const button = (name: string | RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const type = (label: string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });

afterEach(cleanup);

describe("the form (client 0009 decisions 1, 9, 10)", () => {
  it("fills in the folder from the name until it's edited, shows a problem, and starts", async () => {
    const { asked, calls } = await open({ hub: (m) => (m.type === "hub.setup.start" ? { type: "hub.project", id: "p", replyTo: "x", projectId: "game" } : undefined) });
    fireEvent.click(button("Hub"));
    expect(button("Add an existing project")).toBeTruthy();
    fireEvent.click(button("Start a project"));
    expect(button("Start").disabled).toBe(true);
    type("Project name", "Game");
    await act(() => tick(320));
    expect(value("Folder")).toBe("D:\\Proj\\Game");
    fireEvent.click(button("Browse…"));
    await act(() => tick(20));
    await act(() => tick(320));
    expect(screen.getByText("That folder isn't empty.")).toBeTruthy();
    expect(button("Start").disabled).toBe(true);
    type("Folder", "D:\\Games\\Game");
    type("Project name", "Game 2"); // an edited folder no longer follows the name
    await act(() => tick(320));
    expect(value("Folder")).toBe("D:\\Games\\Game");
    fireEvent.click(button("Start"));
    await act(() => tick(20));
    expect(asked("hub.setup.start")).toEqual([{ type: "hub.setup.start", name: "Game 2", root: "D:\\Games\\Game" }]);
    expect(calls.find((c) => c.name === "openProject")!.args).toEqual(["game"]);
  });

  it("has no Browse away from the hub's computer", async () => {
    await open({ local: false });
    fireEvent.click(button("Hub"));
    fireEvent.click(button("Start a project"));
    expect(screen.queryByRole("button", { name: "Browse…" })).toBeNull();
  });

  it("offers nothing of it to someone who isn't the hub owner", async () => {
    await open({ hubOwner: false, card: cardOf() });
    expect(screen.queryByRole("button", { name: "Hub" })).toBeNull();
    expect(screen.queryByText(/Start a project/)).toBeNull();
  });
});

describe("the setup conversation (decisions 2, 8)", () => {
  it("replaces the sections; only the newest message's quick replies can be pressed", async () => {
    const { t, session, asked } = await open({ card: cardOf("setting-up"), talk: { messages: [msg(1, "lead", "Tell me about Game"), msg(2, "lead", "Old question?", ["Old one"]), msg(3, "lead", "Which platform first?", ["Android", "Both"])], setup: setupOf() } });
    expect(screen.getByRole("heading", { name: "Set up Game" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Questions" })).toBeNull();
    expect(button("Setup")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Old one/ })).toBeNull();
    fireEvent.click(button(/Android/));
    await act(() => tick(10));
    expect(t.last("planning.send")).toEqual({ type: "planning.send", topicId: 7, text: "Android" });
    await act(async () => session.handle({ type: "planning.message", id: "m", topic, message: msg(4, "owner", "Android") }));
    expect(screen.queryByRole("button", { name: /Both/ })).toBeNull();
    expect(screen.getByText("The lead is thinking…")).toBeTruthy();
    fireEvent.click(button("Show the setup"));
    await act(() => tick(10));
    expect(t.last("setup.show")).toBeTruthy();
    window.confirm = () => false;
    fireEvent.click(button("Cancel"));
    expect(asked("hub.setup.cancel")).toEqual([]);
    window.confirm = (q) => q === "Delete this setup and its discussion?";
    fireEvent.click(button("Cancel"));
    expect(asked("hub.setup.cancel")).toEqual([{ type: "hub.setup.cancel", projectId: "game" }]);
  });

  it("says when the lead is paused at the usage limit", async () => {
    const { session } = await open({ card: cardOf("setting-up"), talk: { messages: [msg(1, "owner", "A puzzle")], setup: setupOf() } });
    await act(async () => session.handle({ type: "status", id: "s", state: "paused", reason: "usage limit until 15:00", online: [] }));
    expect(screen.getByText(/The lead is paused: usage limit until 15:00/)).toBeTruthy();
  });
});

describe("the setup card (decision 3)", () => {
  const talk = (...cards: SetupOf["cards"]) => ({ messages: [msg(1, "lead", "Tell me"), msg(2, "owner", "A puzzle")], setup: setupOf(...cards) });

  it("confirms with the default names, private, on GitHub", async () => {
    const { t } = await open({ card: cardOf("setting-up"), talk: talk(shown(1, "replaced", 1, { ...CARD, goal: "An older idea" }), shown(2, "shown", 2)) });
    expect(screen.getByText("An earlier setup")).toBeTruthy();
    expect(screen.queryByText("The lead is thinking…")).toBeNull(); // the card was the answer
    expect(screen.getAllByRole("button", { name: "Create the project" })).toHaveLength(1);
    expect(screen.getByText(/Game_Root, game_backend, game_app/)).toBeTruthy();
    fireEvent.click(button("Create the project"));
    await act(() => tick(10));
    expect(t.last("setup.confirm")).toEqual({ type: "setup.confirm", cardId: 2, github: GITHUB });
  });

  it("edits folders (the repository follows), names, account and visibility", async () => {
    const { t } = await open({ card: cardOf("setting-up"), talk: talk(shown(1, "shown", 2)) });
    fireEvent.click(button("Edit names"));
    type("Folder for Backend", "a/b");
    expect(screen.getByText(/can't be a folder name/)).toBeTruthy();
    expect(button("Create the project").disabled).toBe(true);
    type("Folder for Backend", "api");
    expect(value("Repository for api")).toBe("game_api");
    type("Repository for app", "game_api");
    expect(screen.getByText("two repositories have the same name")).toBeTruthy();
    type("Repository for app", "phone");
    type("Folder for Backend", "server"); // still follows, though another name was edited
    expect(value("Repository for server")).toBe("game_server");
    fireEvent.change(screen.getByLabelText("GitHub account"), { target: { value: "acme" } });
    fireEvent.change(screen.getByLabelText("Visibility"), { target: { value: "public" } });
    fireEvent.click(button("Create the project"));
    await act(() => tick(10));
    expect(t.last("setup.confirm")).toEqual({ type: "setup.confirm", cardId: 1, folders: { backend: "server" }, github: { account: "acme", visibility: "public", root: "Game_Root", repos: { server: "game_server", app: "phone" } } });
  });

  it("is local only when unchecked, or when gh isn't ready (with the reason)", async () => {
    const a = await open({ card: cardOf("setting-up"), talk: talk(shown(1, "shown", 2)) });
    fireEvent.click(screen.getByLabelText("Create on GitHub"));
    fireEvent.click(button("Create the project"));
    await act(() => tick(10));
    expect(a.t.last("setup.confirm")).toEqual({ type: "setup.confirm", cardId: 1, github: null });
    cleanup();
    const b = await open({ card: cardOf("setting-up"), talk: talk(shown(1, "shown", 2)), hub: (m) => (m.type === "hub.github" ? { type: "hub.github", id: "g", replyTo: "x", ready: false, reason: "gh isn't logged in.", accounts: [] } : undefined) });
    const box = screen.getByLabelText("Create on GitHub") as HTMLInputElement;
    expect([box.checked, box.disabled]).toEqual([false, true]);
    expect(screen.getByText(/gh isn't logged in/)).toBeTruthy();
    fireEvent.click(button("Create the project"));
    await act(() => tick(10));
    expect(b.t.last("setup.confirm")).toMatchObject({ github: null });
  });

  it("shows why a confirmation was refused and stays", async () => {
    const { t } = await open({ card: cardOf("setting-up"), talk: talk(shown(1, "shown", 2)) });
    t.reply = () => ({ type: "error", id: "e", replyTo: "x", code: "conflict", message: "the lead has shown a newer setup" });
    fireEvent.click(button("Create the project"));
    await act(() => tick(10));
    expect(screen.getByText("the lead has shown a newer setup")).toBeTruthy();
    expect(button("Create the project").disabled).toBe(false);
  });
});

describe("the creation (decisions 4, 6)", () => {
  const progress = (state: "failed" | "done", created: string[] = []): ViewProject["progress"] => ({
    steps: [
      { key: "check", label: "Check the names", state: state === "failed" ? "failed" : "done", ...(state === "failed" ? { error: "alice/game_app is on GitHub already" } : {}) },
      { key: "root", label: "Create the root repository", state: state === "failed" ? "waiting" : "done" },
    ],
    github: GITHUB,
    created,
    folders: ["backend", "app"],
  });

  it("shows a failed step with Retry under new names, and local only while nothing is on GitHub", async () => {
    const { asked, change } = await open({ card: cardOf("failed"), current: true, view: { progress: progress("failed") } });
    expect(screen.getByText("alice/game_app is on GitHub already")).toBeTruthy();
    type("Repository for app", "game_phone");
    fireEvent.click(button("Retry"));
    expect(asked("hub.setup.retry")).toEqual([{ type: "hub.setup.retry", projectId: "game", github: { ...GITHUB, repos: { backend: "game_backend", app: "game_phone" } } }]);
    fireEvent.click(button("Continue local only"));
    expect(asked("hub.setup.retry").at(-1)).toMatchObject({ github: null });
    await change(cardOf("failed"), { progress: progress("failed", ["alice/game_backend"]) });
    expect(screen.queryByRole("button", { name: "Continue local only" })).toBeNull();
    expect((screen.getByLabelText("Repository for backend") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("GitHub account") as HTMLSelectElement).disabled).toBe(true);
  });

  it("writes the docs last, offers 'Open anyway' when stuck, then says it's ready and leads to Access", async () => {
    const { asked, change } = await open({ card: cardOf("writing-docs"), current: true, view: { progress: progress("done") } });
    expect(screen.getByText("Writing the docs")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open anyway" })).toBeNull();
    await change(cardOf("writing-docs"), { progress: progress("done"), stuck: true });
    fireEvent.click(button("Open anyway"));
    expect(asked("hub.setup.open")).toEqual([{ type: "hub.setup.open", projectId: "game" }]);
    await change(cardOf());
    expect(screen.getByText("Game is ready.")).toBeTruthy();
    fireEvent.click(button("Invite people"));
    expect(screen.getByRole("table", { name: "Access" })).toBeTruthy();
    expect(screen.queryByText("Game is ready.")).toBeNull();
  });
});

describe("the picker and the Hub page (decisions 5, 11)", () => {
  it("marks a project that is being set up, and its Hub card only leads back into it", async () => {
    const { calls } = await open({ card: cardOf("setting-up") });
    expect(within(screen.getByRole("list", { name: "Projects" })).getByText("Setting up")).toBeTruthy();
    fireEvent.click(button("Hub"));
    const card = screen.getByLabelText("Project Game");
    expect(within(card).queryByRole("button", { name: "Stop" })).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "Continue the setup" }));
    expect(calls.find((c) => c.name === "openProject")!.args).toEqual(["game"]);
  });

  it("publishes a local project, and retries with what failed", async () => {
    const { asked, change } = await open({ card: cardOf(), view: { localOnly: true, progress: { steps: [{ key: "root", label: "Create the root", state: "done" }], github: null, created: [], folders: [] } } });
    expect(screen.queryByText("Create the root")).toBeNull();
    fireEvent.click(button("Hub"));
    fireEvent.click(button("Publish to GitHub"));
    await act(() => tick(10));
    expect(value("Root repository")).toBe("Game");
    fireEvent.click(button("Create on GitHub"));
    expect(asked("hub.project.publish")).toEqual([{ type: "hub.project.publish", projectId: "game", github: { account: "alice", visibility: "private", root: "Game", repos: {} } }]);
    const github = { account: "alice", visibility: "private" as const, root: "Game", repos: {} };
    await change(cardOf(), { localOnly: true, progress: { steps: [{ key: "check", label: "Check", state: "running" }], github, created: [], folders: [] } });
    expect(screen.getByText("Publishing to GitHub")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    await change(cardOf(), { localOnly: true, progress: { steps: [{ key: "check", label: "Check", state: "failed", error: "taken" }], github, created: [], folders: [] } });
    await act(() => tick(10));
    type("Root repository", "Game2");
    fireEvent.click(button("Retry"));
    expect(asked("hub.project.publish").at(-1)).toMatchObject({ github: { root: "Game2" } });
  });
});
