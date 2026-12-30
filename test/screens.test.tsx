// @vitest-environment jsdom
// Client 0004 decision 20: the app's screens, rendered with React Testing Library against a
// real Session (fake transport and workspace) behind a fake window.huddle, as the main process
// would serve it.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { HostMessage } from "@huddle/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Session } from "../src/core/session.js";
import type { HuddleApi, Snapshot } from "../src/shared/api.js";
import { App } from "../src/renderer/src/App.js";
import { batch, command, FakeTransport, FakeWorkspace, MemoryAllowList, question, tick } from "./fakes.js";

type Calls = { name: string; args: unknown[] }[];

function fakeApi(session: Session | null, extra: Partial<Snapshot> = {}): { api: HuddleApi; calls: Calls } {
  const calls: Calls = [];
  const snap = (): Snapshot => ({
    phase: session ? "client" : "setup",
    appVersion: "0.2.0",
    host: "ws://100.1.2.3:7420/ws",
    folder: "D:\\Huddle\\Game",
    copy: { state: "ready" },
    session: session?.getState() ?? null,
    settings: { startWithWindows: false, theme: "system" },
    update: { state: "idle" },
    checks: null,
    setupError: null,
    ...extra,
  });
  const delegated: Partial<HuddleApi> = {
    snapshot: async () => snap(),
    onSnapshot: (l) => session?.subscribe(() => l(snap())) ?? (() => {}),
    parseInvite: async (text) => {
      const m = /Host: (\S+) · Code: ([A-Z0-9]{4}-[A-Z0-9]{4})/.exec(text);
      return m ? { host: m[1]!, code: m[2]! } : null;
    },
    defaultPlace: async () => "C:\\Users\\a\\Documents\\Huddle",
    checkPlace: async (place: string) => ({ folder: `${place}\\Game`, error: place.includes("taken") ? "taken already exists and isn't a copy from this host. Pick another place." : null }),
    chooseFolder: async () => null,
  };
  for (const name of ["requestBatch", "setDraft", "submit", "stopBatch", "clarify", "messageLead", "decideCommand", "reportCommand", "stopCommand", "approvalDecision", "ownerRequest"] as const)
    (delegated as Record<string, unknown>)[name] = (...args: unknown[]) => (session as unknown as Record<string, (...a: unknown[]) => unknown>)[name]!(...args);
  const api = new Proxy(delegated, {
    get: (target, name: string) => (...args: unknown[]) => {
      calls.push({ name, args });
      const f = (target as Record<string, (...a: unknown[]) => unknown>)[name];
      return f ? f(...args) : Promise.resolve();
    },
  }) as HuddleApi;
  return { api, calls };
}

function welcome(role: "owner" | "developer" = "developer", extra: Partial<Extract<HostMessage, { type: "welcome" }>> = {}): Extract<HostMessage, { type: "welcome" }> {
  return { type: "welcome", id: "w", replyTo: "h", developer: { name: role === "owner" ? "Puya" : "Adrian", role }, status: { state: "running", online: [{ name: "Adrian", role: "developer" }] }, restore: {}, codebase: "Game", ...extra };
}

function connected(role: "owner" | "developer" = "developer", w: Partial<Extract<HostMessage, { type: "welcome" }>> = {}) {
  const t = new FakeTransport();
  const ws = new FakeWorkspace();
  const s = new Session(t, null, { workspace: ws, host: "ws://h/ws", allowList: new MemoryAllowList(), appVersion: "0.2.0" });
  t.reply = (m) => (m.type === "messages.history" ? { type: "messages", id: "m", replyTo: "x", entries: [] } : { type: "ok", id: "r", replyTo: "x" });
  s.welcomed(welcome(role, w));
  return { t, ws, s };
}

async function show(api: HuddleApi) {
  window.huddle = api;
  render(<App />);
  await act(() => tick(10));
}

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
});
afterEach(cleanup);

describe("setup (decisions 7, 16, 18)", () => {
  it("takes the host and code from a pasted invite and joins", async () => {
    const { api, calls } = fakeApi(null);
    await show(api);
    expect(screen.getByRole("button", { name: "Join" })).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByPlaceholderText(/Join Huddle/), { target: { value: "Join Huddle: install it from http://x/download\nHost: 100.1.2.3:7420 · Code: ABCD-EF12 (single use)" } });
    await act(() => tick(10));
    expect(screen.getByPlaceholderText("Code")).toHaveProperty("value", "ABCD-EF12");
    fireEvent.click(screen.getByRole("button", { name: "Join" }));
    expect(calls.find((c) => c.name === "join")!.args[0]).toEqual({ host: "100.1.2.3:7420", code: "ABCD-EF12" });
  });

  it("after joining, asks for a place and gets the code into <place>\\<project>", async () => {
    const { s } = connected();
    const { api, calls } = fakeApi(s, { phase: "folder", folder: null, copy: { state: "none" } });
    await show(api);
    await act(() => tick(300));
    expect(screen.getByRole("heading", { name: "Where should your copy of Game go?" })).toBeTruthy();
    expect(screen.getByDisplayValue("C:\\Users\\a\\Documents\\Huddle")).toBeTruthy();
    expect(screen.getByText("C:\\Users\\a\\Documents\\Huddle\\Game")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Place"), { target: { value: "D:\\taken" } });
    await act(() => tick(300));
    expect(screen.getByText(/isn't a copy from this host/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Get the code" })).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByLabelText("Place"), { target: { value: "D:\\Proj" } });
    await act(() => tick(300));
    fireEvent.click(screen.getByRole("button", { name: "Get the code" }));
    await act(() => tick(10));
    expect(calls.find((c) => c.name === "chooseFolder")!.args[0]).toBe("D:\\Proj");
  });

  it("shows the clone's progress, and a failed clone with Try again", async () => {
    const { s } = connected();
    await show(fakeApi(s, { copy: { state: "cloning", stage: "Receiving objects", percent: 40 } }).api);
    expect(screen.getByText(/Receiving objects 40%/)).toBeTruthy();
    cleanup();
    const { api, calls } = fakeApi(s, { copy: { state: "error", error: "couldn't get the code: host unreachable" } });
    await show(api);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(calls.some((c) => c.name === "retryCopy")).toBe(true);
  });

  it("on the host's computer: Changes has nothing to send and Settings can't move the codebase", async () => {
    const { s } = connected();
    await show(fakeApi(s, { copy: { state: "local" }, folder: "D:\\Proj\\Game" }).api);
    fireEvent.click(screen.getByRole("button", { name: "Changes" }));
    expect(screen.getByRole("heading", { name: "You're on the host's computer" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send as recommendation" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getByRole("heading", { name: "The codebase" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Move…" })).toBeNull();
  });
});

describe("questions (decisions 1, 13, 14)", () => {
  it("chooses nothing, moves on when an option is chosen, opens the review only when all are handled, then submits", async () => {
    const { t, s } = connected();
    s.handle(batch(1, [question(1, { options: [{ label: "Yes (Recommended)" }, { label: "No" }] }), question(2, { multiSelect: true, text: "Which jobs?" }), question(3)]));
    await show(fakeApi(s).api);
    expect(screen.getByText("Question 1?")).toBeTruthy();
    // The lead's own "(Recommended)" isn't repeated next to the tag.
    expect(screen.getByText("Yes")).toBeTruthy();
    expect(screen.getByText("Recommended")).toBeTruthy();
    expect(screen.getAllByRole("radio").some((r) => (r as HTMLInputElement).checked)).toBe(false);
    expect(screen.getByRole("tab", { name: "Review" })).toHaveProperty("disabled", true);
    expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", true);

    // One click answers Q1 and shows Q2; Back returns to Q1 with the choice kept.
    fireEvent.click(screen.getByRole("radio", { name: /No/ }));
    await act(() => tick(10));
    expect(screen.getByText("Which jobs?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect((screen.getByRole("radio", { name: /No/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    // Q2 (multi-select): ticks don't move on; the tick survives typing Other; Next does.
    expect(screen.getAllByRole("checkbox").some((r) => (r as HTMLInputElement).checked)).toBe(false);
    fireEvent.click(screen.getByRole("checkbox", { name: /No/ }));
    fireEvent.change(screen.getByPlaceholderText("Your own answer"), { target: { value: "a beekeeper" } });
    await act(() => tick(10));
    expect(screen.getByText("Which jobs?")).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: /No/ }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    // Q3: skip needs a reason before Next; then the review (now open).
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(screen.getByRole("button", { name: "Next" })).toHaveProperty("disabled", true);
    fireEvent.change(screen.getByPlaceholderText(/need to check X/), { target: { value: "ask Puya" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await act(() => tick(10));
    expect(screen.getByText("Review your answers")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Review" })).toHaveProperty("disabled", false);
    expect(screen.getByText("No; Other: a beekeeper")).toBeTruthy();
    expect(screen.getByText("skip: ask Puya")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await act(() => tick(10));
    expect(t.last("batch.answers")).toEqual({
      type: "batch.answers",
      batchId: 1,
      next: false,
      answers: [
        { kind: "answer", questionId: 1, choices: [1] },
        { kind: "answer", questionId: 2, choices: [1], other: "a beekeeper" },
        { kind: "skip", questionId: 3, reason: "ask Puya" },
      ],
    });
    expect(screen.getByText("No questions waiting")).toBeTruthy();
  });

  it("starts the next batch at its first question, not at the review", async () => {
    const { t, s } = connected();
    s.handle(batch(1, [question(1)]));
    t.reply = (m) => {
      if (m.type === "batch.answers") s.handle(batch(2, [question(2)])); // arrives right behind the submit
      return m.type === "messages.history" ? { type: "messages", id: "m", replyTo: "x", entries: [] } : { type: "ok", id: "r", replyTo: "x" };
    };
    await show(fakeApi(s).api);
    fireEvent.click(screen.getByRole("radio", { name: /Yes/ }));
    await act(() => tick(10));
    fireEvent.click(screen.getByRole("button", { name: "Submit and get next batch" }));
    await act(() => tick(20));
    expect(screen.getByText("Question 2?")).toBeTruthy();
    expect(screen.queryByText("Review your answers")).toBeNull();
  });

  it("stops: sends what's answered and gives the rest back", async () => {
    const { t, s } = connected();
    s.handle(batch(4, [question(1), question(2)]));
    await show(fakeApi(s).api);
    fireEvent.click(screen.getByRole("radio", { name: /Maybe/ }));
    await act(() => tick(10));
    fireEvent.click(screen.getByRole("button", { name: "Stop here…" }));
    expect(screen.getByText("Send the 1 you've handled and give the other 1 back, for later or for someone else?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Stop and send" }));
    await act(() => tick(10));
    expect(t.last("batch.answers")).toEqual({ type: "batch.answers", batchId: 4, next: false, stop: true, answers: [{ kind: "answer", questionId: 1, choices: [2] }] });
    expect(screen.getByText("No questions waiting")).toBeTruthy();
  });

  it("asks the lead about a question and shows the reply in place", async () => {
    const { t, s } = connected();
    s.handle(batch(1, [question(1)]));
    await show(fakeApi(s).api);
    fireEvent.click(screen.getByRole("button", { name: "Ask the lead about this" }));
    fireEvent.change(screen.getByPlaceholderText(/for the lead/), { target: { value: "Which version?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send to the lead" }));
    await act(() => tick(10));
    expect(t.last("question.clarify")).toMatchObject({ batchId: 1, questionId: 1, text: "Which version?" });
    expect(screen.getByText(/waiting for the reply/)).toBeTruthy();
  });
});

describe("commands (decision 3)", () => {
  it("asks first (showing what's missing), runs once with live output, takes a report, then keeps it in the history", async () => {
    const { t, ws, s } = connected();
    ws.hold = true;
    await show(fakeApi(s).api);
    await act(async () => {
      s.handle(command(1));
      await tick(10);
    });
    // A command waiting brings Commands to the front, with a banner.
    expect(screen.getByRole("heading", { name: 'The host wants to run "run-game"' })).toBeTruthy();
    expect(screen.getByText("gradlew runClient")).toBeTruthy();
    expect(screen.getByText(/Why: try the urn/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Run once" }));
    await act(() => tick(30));
    expect(t.last("command.decision")).toEqual({ type: "command.decision", commandId: 1, decision: "once" });
    expect(screen.getByText(/line 1\s+line 2/)).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(/texture is missing/), { target: { value: "the urn spins" } });
    fireEvent.click(screen.getByRole("button", { name: "Send report" }));
    await act(() => tick(10));
    expect(t.last("command.report")).toEqual({ type: "command.report", commandId: 1, text: "the urn spins" });
    await act(async () => {
      ws.finish();
      await tick(30);
    });
    const history = screen.getByRole("heading", { name: "History" }).parentElement!;
    expect(within(history).getByText("exit 0")).toBeTruthy();
    fireEvent.click(within(history).getByText("run-game"));
    expect(screen.getByText("Output of run-game")).toBeTruthy();
  });

  it("declines with a reason", async () => {
    const { t, s } = connected();
    s.handle(command(2, { name: undefined, run: "rm -rf build" }));
    await show(fakeApi(s).api);
    expect(screen.getByRole("heading", { name: "The host wants to run a one-off command" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Always allow/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Decline…" }));
    fireEvent.change(screen.getByPlaceholderText(/Why not/), { target: { value: "not now" } });
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    await act(() => tick(10));
    expect(t.last("command.decision")).toEqual({ type: "command.decision", commandId: 2, decision: "declined", reason: "not now" });
  });
});

describe("messages, owner and updates", () => {
  it("sends a message to the lead from Messages", async () => {
    const { t, s } = connected();
    await show(fakeApi(s).api);
    fireEvent.click(screen.getByRole("button", { name: "Messages" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "I'm back after lunch" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await act(() => tick(10));
    expect(t.last("lead.message")).toMatchObject({ text: "I'm back after lunch" });
  });

  it("shows Owner only to the owner; approvals there and as a banner", async () => {
    const dev = connected();
    await show(fakeApi(dev.s).api);
    expect(screen.queryByRole("button", { name: "Owner" })).toBeNull();
    cleanup();

    const { t, s } = connected("owner");
    t.reply = (m) => (m.type === "queue.list" ? { type: "queue", id: "q", replyTo: "x", questions: [] } : m.type === "messages.history" ? { type: "messages", id: "m", replyTo: "x", entries: [] } : { type: "ok", id: "r", replyTo: "x" });
    s.handle({ type: "approval", id: "a", approvalId: 7, requestedBy: "lead", what: "push the feature branch", why: "feature done" });
    await show(fakeApi(s).api);
    expect(screen.getByText(/asks to:/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    expect(screen.getByRole("heading", { name: "The lead asks to: push the feature branch" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await act(() => tick(10));
    expect(t.last("approval.decision")).toMatchObject({ approvalId: 7, approve: true });
  });

  it("offers a newer app from the host; an incompatible host leaves only the update", async () => {
    const { s } = connected("developer", { app: { version: "0.3.0" } });
    const { api, calls } = fakeApi(s);
    await show(api);
    expect(screen.getByText(/Huddle 0.3.0 is available \(you have 0.2.0\)/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Update and restart" }));
    expect(calls.some((c) => c.name === "downloadUpdate")).toBe(true);
    cleanup();

    const old = connected();
    old.s.mustUpdate();
    await show(fakeApi(old.s).api);
    expect(screen.getByText("Huddle needs an update")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Questions" })).toBeNull();
  });

  it("switches the theme in Settings (decision 15)", async () => {
    const { s } = connected();
    const { api, calls } = fakeApi(s);
    await show(api);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect((screen.getByRole("radio", { name: "Follow Windows" }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));
    expect(calls.find((c) => c.name === "setSettings")!.args[0]).toEqual({ theme: "dark" });
  });
});
