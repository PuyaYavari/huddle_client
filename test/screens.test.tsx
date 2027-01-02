// @vitest-environment jsdom
// Client 0004 decision 20: the app's screens, rendered with React Testing Library against a
// real Session (fake transport and workspace) behind a fake window.huddle, as the main process
// would serve it.
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { HostMessage, HubMessage, HubView } from "@huddle/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Session } from "../src/core/session.js";
import type { HubState, HuddleApi, Snapshot } from "../src/shared/api.js";
import { App } from "../src/renderer/src/App.js";
import { batch, command, FakeTransport, FakeWorkspace, MemoryAllowList, question, tick } from "./fakes.js";

type Calls = { name: string; args: unknown[] }[];

function fakeApi(session: Session | null, extra: Partial<Snapshot> = {}): { api: HuddleApi; calls: Calls } {
  const calls: Calls = [];
  const snap = (): Snapshot => ({
    phase: session ? "client" : "setup",
    platform: "pc",
    phone: null,
    hub: session
      ? {
          address: "ws://100.1.2.3:7420/ws",
          connection: "connected",
          person: { id: 1, name: session.getState().me?.name ?? "Bob", hubOwner: false },
          projects: [{ id: "game", name: "Game", role: session.getState().me?.role ?? "developer", state: "running", waiting: 0 }],
          drafts: [],
          view: null,
          current: "game",
          notice: null,
          newApp: null,
          devices: [],
          phones: null,
        }
      : null,
    starting: null,
    mustUpdate: false,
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
  for (const name of ["requestBatch", "setDraft", "submit", "stopBatch", "clarify", "messageLead", "decideCommand", "reportCommand", "stopCommand", "approvalDecision", "ownerRequest", "openTopic", "startTopic", "sendTopic", "applyProposal", "rejectProposal"] as const)
    (delegated as Record<string, unknown>)[name] = (...args: unknown[]) => (session as unknown as Record<string, (...a: unknown[]) => unknown>)[name]!(...args);
  // Names that differ between the window's API and the session (as in main/index.ts).
  for (const [name, method] of [["refreshOverview", "requestOverviewRefresh"], ["planningVisible", "setPlanningVisible"], ["reorderPlan", "reorder"]] as const)
    (delegated as Record<string, unknown>)[name] = (...args: unknown[]) => (session as unknown as Record<string, (...a: unknown[]) => unknown>)[method]!(...args);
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
  return { type: "welcome", id: "w", replyTo: "h", developer: { name: role === "owner" ? "Alice" : "Bob", role }, status: { state: "running", online: [{ name: "Bob", role: "developer" }] }, restore: {}, codebase: "Game", ...extra };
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
    fireEvent.change(screen.getByPlaceholderText(/need to check X/), { target: { value: "ask Alice" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await act(() => tick(10));
    expect(screen.getByText("Review your answers")).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Review" })).toHaveProperty("disabled", false);
    expect(screen.getByText("No; Other: a beekeeper")).toBeTruthy();
    expect(screen.getByText("skip: ask Alice")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await act(() => tick(10));
    expect(t.last("batch.answers")).toEqual({
      type: "batch.answers",
      batchId: 1,
      next: false,
      answers: [
        { kind: "answer", questionId: 1, choices: [1] },
        { kind: "answer", questionId: 2, choices: [1], other: "a beekeeper" },
        { kind: "skip", questionId: 3, reason: "ask Alice" },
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

// ---- progress and planning (client 0005) ----------------------------------------------

const now = new Date().toISOString();
type Feature = Extract<HostMessage, { type: "overview" }>["features"][number];
function feat(key: string, extra: Partial<Feature> = {}): Feature {
  return { key, level: "project", parent: null, group: null, name: key, status: "Discussing", description: "", milestones: [], docs: [], questions: { unanswered: 0, total: 0 }, updatedAt: now, ...extra };
}
const FEATURES = [
  feat("product/0003", { level: "product", name: "Villager AI", group: "Villager AI", status: "In progress (Alice)", description: "Villagers that **think**.\n\n| Part | State |\n|---|---|\n| Brain | done |", milestones: [{ text: "discussed", done: true }, { text: "built", done: false }], questions: { unanswered: 2, total: 9 } }),
  feat("mod/0007", { parent: "product/0003", name: "Brain", status: "Done", milestones: [{ text: "built", done: true }] }),
  feat("mod/0008", { parent: "product/0003", name: "Offline life", questions: { unanswered: 2, total: 4 } }),
  feat("product/0002", { level: "product", name: "Safe districts", status: "Done" }),
  feat("plan/languages", { level: "plan", name: "Languages", status: "Not scheduled" }),
];

/** A fake host for the planning requests, with one topic and its proposals. */
function planningHost(role: "owner" | "developer") {
  const c = connected(role);
  const topic = { id: 1, subject: "Feature order", feature: null, startedBy: "owner" as const, why: null, createdAt: now, lastAt: now, lastFrom: null, openProposals: 1 };
  const proposal = { id: 5, topicId: 1, title: "Languages before Quests", why: "Translators are ready", changes: [{ what: "Plan order", before: "Quests, Languages", after: "Languages, Quests" }], state: "open" as const, reason: null, commits: [], diff: null, createdAt: now, decidedAt: null };
  let order = ["product/0003", "plan/languages"];
  c.t.reply = (m) => {
    switch (m.type) {
      case "overview.get":
        return { type: "overview", id: "o", replyTo: "x", features: FEATURES, order, building: false };
      case "planning.topics":
        return { type: "topics", id: "t", replyTo: "x", topics: [topic] };
      case "planning.open":
        if (m.feature) return { type: "topic", id: "t", replyTo: "x", topic: { ...topic, id: 2, subject: m.feature, feature: m.feature, openProposals: 0 }, messages: [], proposals: [], leadWorking: false };
        return { type: "topic", id: "t", replyTo: "x", topic: { ...topic, id: 3, subject: m.subject! }, messages: [], proposals: [], leadWorking: false };
      case "planning.topic":
        return { type: "topic", id: "t", replyTo: "x", topic, messages: [{ id: 1, topicId: 1, from: "lead", text: "Here's the order:\n- **Villager AI**\n- Languages", at: now }], proposals: [proposal], leadWorking: false };
      case "plan.reorder":
        order = m.keys;
        return { type: "ok", id: "k", replyTo: "x" };
      case "plan.history":
        return { type: "history", id: "h", replyTo: "x", items: [{ id: 1, at: now, why: "Plan: languages added", commit: ".@abcdef1234567890", files: ["features/README.md"], diff: "diff --git a/features/README.md b/features/README.md\n--- a/features/README.md\n+++ b/features/README.md\n@@ -1,2 +1,2 @@\n-1. Quests\n+1. Languages\n", proposalId: 5 }] };
      case "questions.byFeature":
        return {
          type: "feature.questions",
          id: "q",
          replyTo: "x",
          groups: [
            { key: "mod/0008", name: "mod/0008 Offline life", unanswered: [{ id: 7, topic: "mod/features/0008/README.md", text: "Do villagers sleep?", state: "assigned", assignedTo: "Bob", target: null, waitingSince: now, heldOn: [] }], answered: [{ questionId: 3, text: "Night shifts?", by: "Alice", answer: "Yes", at: now }] },
            { key: null, name: "General", unanswered: [], answered: [{ questionId: 1, text: "Tabs?", by: "Bob", answer: "Spaces", at: now }] },
          ],
        };
      case "messages.history":
        return { type: "messages", id: "m", replyTo: "x", entries: [] };
      default:
        return { type: "ok", id: "r", replyTo: "x" };
    }
  };
  return { ...c, topic, proposal };
}

describe("progress (client 0005 decisions 2, 6)", () => {
  it("shows product features in tabs with bars and counts, expanding to the description, checklist and project features", async () => {
    const { s } = planningHost("developer");
    await s.refreshOverview();
    await show(fakeApi(s).api);
    fireEvent.click(screen.getByRole("button", { name: "Progress" }));
    expect(screen.getByRole("tab", { name: /In progress 1/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Not started yet 1/ })).toBeTruthy();
    expect(screen.getByRole("tab", { name: /Complete 1/ })).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Villager AI progress" }).getAttribute("aria-valuenow")).toBe("1");
    expect(screen.getByText("2/9 questions")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /mod\/0007/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Villager AI/ }));
    expect(screen.getByText("think").tagName).toBe("B");
    expect(screen.getByRole("cell", { name: "done" })).toBeTruthy();
    expect(screen.getByText(/☐ built/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /mod\/0007 Brain/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Discuss in Planning" })).toBeNull(); // developers don't plan
    expect(screen.queryByRole("button", { name: "Refresh" })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Not started yet/ }));
    expect(screen.getByText("Languages")).toBeTruthy();
  });

  it("says the overview is being built, and highlights what changed", async () => {
    const { s, t } = planningHost("owner");
    const reply = t.reply;
    t.reply = (m) => (m.type === "overview.get" ? { type: "overview", id: "o", replyTo: "x", features: [], order: [], building: true } : reply(m));
    await s.refreshOverview();
    await show(fakeApi(s).api);
    fireEvent.click(screen.getByRole("button", { name: "Progress" }));
    expect(screen.getByText(/The lead is building the overview/)).toBeTruthy();
    t.reply = reply;
    await act(async () => {
      s.handle({ type: "overview.changed", id: "c", keys: ["product/0003"], order: false });
      await tick(20);
    });
    expect(screen.getByRole("button", { name: /Villager AI/ }).closest(".feature")!.className).toContain("highlight");
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(t.last("overview.refresh")).toBeTruthy();
  });
});

describe("planning (client 0005 decisions 1, 3-5, 7, 8)", () => {
  it("shows the order and the open topic; the owner reorders, writes, applies and rejects proposals", async () => {
    const { s, t } = planningHost("owner");
    await act(async () => {
      s.welcomed(welcome("owner"));
      await tick(20);
    });
    const { api } = fakeApi(s);
    await show(api);
    fireEvent.click(screen.getByRole("button", { name: "Planning" }));
    await act(() => tick(20));
    const order = screen.getByRole("list", { name: "Plan order" });
    expect(within(order).getAllByRole("listitem").map((li) => li.textContent)).toEqual([expect.stringContaining("Villager AI"), expect.stringContaining("Languages")]);
    // The lead's reply as markdown; the proposal card.
    expect(screen.getByText("Villager AI", { selector: "b" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Proposal: Languages before Quests" })).toBeTruthy();
    // Each feature is one container with its group's name inside (decision 10).
    expect(within(order).getAllByRole("listitem")[0]!.querySelector(".item-group")!.textContent).toBe("Villager AI");
    expect(within(order).getAllByRole("listitem")[1]!.querySelector(".item-group")).toBeNull();
    expect(screen.queryByRole("button", { name: /Move .* up/ })).toBeNull(); // the arrows belong to the open feature
    // One feature open at a time: its details on top, then its conversation.
    fireEvent.click(within(order).getByRole("button", { name: /Languages/ }));
    await act(() => tick(20));
    expect(t.last("planning.open")).toMatchObject({ feature: "plan/languages" });
    expect(screen.getByRole("heading", { name: "Languages" })).toBeTruthy();
    expect(screen.getByText(/not started \(plan\)/)).toBeTruthy();
    expect(screen.getByPlaceholderText("Write to the lead…")).toBeTruthy();
    expect(within(order).getByRole("button", { name: /Languages/ }).getAttribute("aria-current")).toBe("true");
    fireEvent.click(within(order).getByRole("button", { name: /Villager AI/ }));
    await act(() => tick(20));
    expect(screen.getByRole("heading", { name: "Villager AI" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Languages" })).toBeNull();
    expect(screen.getByText("think").tagName).toBe("B");
    expect(within(order).getByRole("button", { name: /Languages/ }).getAttribute("aria-current")).toBeNull();
    fireEvent.click(within(order).getByRole("button", { name: /Languages/ }));
    await act(() => tick(20));
    fireEvent.click(screen.getByRole("button", { name: "Move Languages up" }));
    await act(() => tick(10));
    expect(t.last("plan.reorder")).toMatchObject({ keys: ["plan/languages", "product/0003"] });
    expect(within(order).getAllByRole("listitem")[0]!.textContent).toContain("Languages");
    // Back to the general topic.
    fireEvent.click(within(screen.getByRole("list", { name: "Topics" })).getByRole("button", { name: "Feature order" }));
    await act(() => tick(20));
    expect(screen.getByRole("heading", { name: "Proposal: Languages before Quests" })).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("Write to the lead…"), { target: { value: "Why Languages first?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await act(() => tick(10));
    expect(t.last("planning.send")).toMatchObject({ topicId: 1, text: "Why Languages first?" });
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(t.last("proposal.apply")).toMatchObject({ proposalId: 5 });
    fireEvent.click(screen.getByRole("button", { name: "Reject…" }));
    fireEvent.change(screen.getByPlaceholderText(/Why not/), { target: { value: "Quests first" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    await act(() => tick(10));
    expect(t.last("proposal.reject")).toMatchObject({ proposalId: 5, reason: "Quests first" });
    // The history with its diff.
    fireEvent.click(screen.getByRole("button", { name: "History" }));
    await act(() => tick(20));
    expect(screen.getByText("Plan: languages added")).toBeTruthy();
    expect(screen.getByText("+1. Languages").className).toContain("add");
  });

  it("counts the lead's replies while elsewhere, as a badge on Planning; a new topic and the waiting note", async () => {
    const { s, t, topic } = planningHost("owner");
    await act(async () => {
      s.welcomed(welcome("owner"));
      await tick(20);
    });
    await show(fakeApi(s).api);
    await act(async () => {
      s.handle({ type: "planning.message", id: "pm", topic: { ...topic, lastFrom: "lead" }, message: { id: 9, topicId: 1, from: "lead", text: "A new idea", at: now } });
      await tick(10);
    });
    expect(within(screen.getByRole("button", { name: /Planning/ })).getByText("1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Planning/ }));
    await act(() => tick(30));
    expect(s.getState().planning.unread).toEqual({});
    await act(async () => {
      s.handle({ type: "planning.message", id: "pm2", topic: { ...topic, lastFrom: "owner" }, message: { id: 10, topicId: 1, from: "owner", text: "Hm?", at: new Date(Date.now() + 1000).toISOString() } });
      s.handle({ type: "planning.lead", id: "pl", working: true });
      await tick(10);
    });
    expect(screen.getByText(/The lead is working on something else; it answers this next/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "+ New topic" }));
    fireEvent.change(screen.getByPlaceholderText(/Subject/), { target: { value: "Release in spring?" } });
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    await act(() => tick(10));
    expect(t.last("planning.open")).toMatchObject({ subject: "Release in spring?" });
  });

  it("drags a feature by its grip, with a line where it will land", async () => {
    const { s, t } = planningHost("owner");
    await act(async () => {
      s.welcomed(welcome("owner"));
      await tick(20);
    });
    await show(fakeApi(s).api);
    fireEvent.click(screen.getByRole("button", { name: "Planning" }));
    await act(() => tick(20));
    const order = screen.getByRole("list", { name: "Plan order" });
    const [villager, languages] = within(order).getAllByRole("listitem");
    const dataTransfer = { setData: () => {}, effectAllowed: "", dropEffect: "" };
    expect(villager!.getAttribute("draggable")).toBe("true");
    expect(villager!.querySelector(".grip")).toBeTruthy();
    fireEvent.dragStart(villager!, { dataTransfer });
    expect(villager!.className).toContain("dragging");
    fireEvent.dragOver(languages!, { dataTransfer, clientY: 10 }); // the lower half (jsdom has no sizes): after Languages
    expect(languages!.className).toContain("drop-after");
    fireEvent.drop(languages!, { dataTransfer });
    await act(() => tick(10));
    expect(t.last("plan.reorder")).toMatchObject({ keys: ["plan/languages", "product/0003"] });
    expect(order.querySelector(".dragging, .drop-before, .drop-after")).toBeNull();
  });

  it("shows developers only the order, read-only", async () => {
    const { s } = planningHost("developer");
    await s.refreshOverview();
    await show(fakeApi(s).api);
    fireEvent.click(screen.getByRole("button", { name: "Planning" }));
    expect(within(screen.getByRole("list", { name: "Plan order" })).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: /Move .* up/ })).toBeNull();
    expect(screen.queryByPlaceholderText("Write to the lead…")).toBeNull();
    expect(screen.queryByRole("list", { name: "Topics" })).toBeNull();
    // A developer opens a feature to read its details.
    fireEvent.click(within(screen.getByRole("list", { name: "Plan order" })).getByRole("button", { name: /Villager AI/ }));
    expect(screen.getByRole("heading", { name: "Villager AI" })).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Villager AI progress" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Move .* up/ })).toBeNull();
    expect(screen.queryByPlaceholderText("Write to the lead…")).toBeNull();
  });
});

describe("the owner's open questions by feature (product 0003 decision 10)", () => {
  it("has a box per feature with unanswered/total; answered ones folded", async () => {
    const { s } = planningHost("owner");
    await show(fakeApi(s).api);
    fireEvent.click(screen.getByRole("button", { name: "Owner" }));
    fireEvent.click(screen.getByRole("button", { name: "Open questions" }));
    await act(() => tick(20));
    const box = screen.getByText("mod/0008 Offline life").closest("details")!;
    expect(box.open).toBe(true);
    expect(within(box).getByText("1/2 unanswered")).toBeTruthy();
    expect(within(box).getByText("Do villagers sleep?")).toBeTruthy();
    expect(within(box).getByText("Answered (1)")).toBeTruthy();
    const general = screen.getByText("General").closest("details")!;
    expect(general.open).toBe(false);
    expect(within(general).getByText("0/1 unanswered")).toBeTruthy();
  });
});

// ---- projects and the hub (client 0006) ------------------------------------------------

const view: HubView = {
  projects: [
    { id: "game", name: "Game", root: "D:\\Proj\\Game", state: "running", idleMinutes: 120, alwaysOn: false, settings: { builder: true }, startedAt: new Date(Date.now() - 65 * 60_000).toISOString(), error: null, connected: ["Bob"], waitingFor: [] },
    { id: "tool", name: "Tool", root: "D:\\Proj\\Tool", state: "failed", idleMinutes: 60, alwaysOn: false, settings: { builder: false }, startedAt: null, error: "exited with code 1\nboom", connected: [], waitingFor: [] },
  ],
  people: [
    { id: 1, name: "Alice", hubOwner: true, device: "pc", lastSeen: null, online: true },
    { id: 2, name: "Bob", hubOwner: false, device: "laptop", lastSeen: null, online: false },
  ],
  access: [{ personId: 2, projectId: "game", role: "developer" }],
  usage: [{ projectId: "game", day: "2027-01-01", tokensIn: 1000, tokensOut: 500, cost: 1.25 }],
  paused: null,
};

function hubState(extra: Partial<HubState> = {}): HubState {
  return {
    address: "ws://100.1.2.3:7420/ws",
    connection: "connected",
    person: { id: 2, name: "Bob", hubOwner: false },
    projects: [
      { id: "game", name: "Game", role: "developer", state: "running", waiting: 2 },
      { id: "tool", name: "Tool", role: "owner", state: "asleep", waiting: 0 },
    ],
    drafts: ["tool"],
    view: null,
    current: null,
    notice: null,
    newApp: null,
    devices: [],
    phones: null,
    ...extra,
  };
}

/** The window's API with a fixed snapshot (no project open) and scripted hub replies. */
function hubApi(snapExtra: Partial<Snapshot>, reply: (m: { type: string }) => HubMessage | { error: string } = () => ({ type: "ok", id: "o", replyTo: "x" })) {
  const calls: Calls = [];
  const snap: Snapshot = {
    phase: "picker",
    platform: "pc",
    phone: null,
    hub: hubState(),
    starting: null,
    mustUpdate: false,
    appVersion: "0.4.0",
    host: null,
    folder: null,
    copy: { state: "none" },
    session: null,
    settings: { startWithWindows: false, theme: "system" },
    update: { state: "idle" },
    checks: null,
    setupError: null,
    ...snapExtra,
  };
  const api = new Proxy({} as HuddleApi, {
    get: (_t, name: string) => (...args: unknown[]) => {
      calls.push({ name, args });
      if (name === "snapshot") return Promise.resolve(snap);
      if (name === "onSnapshot") return () => {};
      if (name === "hubRequest") return Promise.resolve(reply(args[0] as { type: string }));
      if (name === "pickFolder") return Promise.resolve("D:\\Proj\\New");
      return Promise.resolve();
    },
  });
  return { api, calls };
}

describe("projects (client 0006)", () => {
  it("picks a project from cards with role, state, waiting questions and unsent answers", async () => {
    const { api, calls } = hubApi({});
    await show(api);
    expect(screen.getByRole("heading", { name: "Your projects" })).toBeTruthy();
    const cards = within(screen.getByRole("list", { name: "Projects" })).getAllByRole("listitem");
    expect(cards).toHaveLength(2);
    expect(within(cards[0]!).getByText("Running")).toBeTruthy();
    expect(within(cards[0]!).getByTitle("2 questions waiting for you")).toBeTruthy();
    expect(within(cards[1]!).getByText("Asleep: opens in a few seconds")).toBeTruthy();
    expect(within(cards[1]!).getByText("Unsent answers")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Hub" })).toBeNull();
    fireEvent.click(cards[1]!);
    expect(calls.find((c) => c.name === "openProject")!.args).toEqual(["tool"]);
  });

  it("switches from the sidebar: badges of other projects, All projects", async () => {
    const { api, calls } = hubApi({ phase: "starting", hub: hubState({ current: "tool" }), starting: { projectId: "tool", name: "Tool" } });
    await show(api);
    expect(screen.getByRole("heading", { name: "Starting Tool…" })).toBeTruthy();
    const button = screen.getByRole("button", { name: "Project: Tool" });
    expect(within(button).getByText("2")).toBeTruthy();
    fireEvent.click(button);
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((m) => m.textContent)).toEqual(["Game2", "Tool", "All projects"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Game2" }));
    expect(calls.find((c) => c.name === "openProject")!.args).toEqual(["game"]);
    fireEvent.click(screen.getByRole("button", { name: "Project: Tool" }));
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "All projects" }));
    expect(calls.some((c) => c.name === "showPicker")).toBe(true);
  });

  it("shows why a project couldn't open, the log, and Try again", async () => {
    const { api, calls } = hubApi({ phase: "starting", hub: hubState({ current: "tool" }), starting: { projectId: "tool", name: "Tool", error: "Tool failed to start", log: "exited with code 1\nboom" } });
    await show(api);
    expect(screen.getByRole("heading", { name: "Tool couldn't open" })).toBeTruthy();
    expect(screen.getByText(/boom/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(calls.find((c) => c.name === "openProject")!.args).toEqual(["tool"]);
  });

  it("offers the hub's newer app in the picker", async () => {
    const { api } = hubApi({ hub: hubState({ newApp: "0.4.1" }) });
    await show(api);
    expect(screen.getByText(/Huddle 0.4.1 is available \(you have 0.4.0\)/)).toBeTruthy();
  });
});

describe("the hub owner's Hub section (client 0006 decision 1)", () => {
  const owner = () => hubState({ person: { id: 1, name: "Alice", hubOwner: true }, view });

  it("lists projects with state, uptime and usage; adds one with its starter huddle.json", async () => {
    const { api, calls } = hubApi({ hub: owner() }, (m) =>
      m.type === "hub.project.add" ? { type: "hub.project", id: "p", replyTo: "x", projectId: "new", starter: '{\n  "commands": {}\n}\n' } : { type: "ok", id: "o", replyTo: "x" },
    );
    await show(api);
    fireEvent.click(screen.getByRole("button", { name: "Hub" }));
    const game = screen.getByLabelText("Project Game");
    expect(within(game).getByText(/up 1 h 5 min/)).toBeTruthy();
    expect(within(game).getByText(/1,500 tokens, ~\$1.25/)).toBeTruthy();
    expect(within(screen.getByLabelText("Project Tool")).getByText("It failed to start")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add an existing project" }));
    fireEvent.change(screen.getByLabelText("Project name"), { target: { value: "New" } });
    fireEvent.click(screen.getByRole("button", { name: "Browse…" }));
    await act(() => tick(10));
    expect(screen.getByLabelText("Root folder")).toHaveProperty("value", "D:\\Proj\\New");
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    await act(() => tick(10));
    expect(calls.find((c) => c.name === "hubRequest" && (c.args[0] as { type: string }).type === "hub.project.add")!.args[0]).toEqual({ type: "hub.project.add", name: "New", root: "D:\\Proj\\New" });
    expect(screen.getByRole("heading", { name: "A huddle.json for New" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save huddle.json" }));
    await act(() => tick(10));
    expect(calls.some((c) => c.name === "hubRequest" && (c.args[0] as { type: string; projectId?: string }).type === "hub.project.huddleJson")).toBe(true);
    expect(screen.getByText(/the lead will commit it/)).toBeTruthy();
  });

  it("changes a project's idle time and settings; stops it", async () => {
    const { api, calls } = hubApi({ hub: owner() });
    await show(api);
    fireEvent.click(screen.getByRole("button", { name: "Hub" }));
    const game = screen.getByLabelText("Project Game");
    fireEvent.change(within(game).getByLabelText("Idle minutes"), { target: { value: "30" } });
    fireEvent.change(within(game).getByLabelText("Effort"), { target: { value: "high" } });
    fireEvent.click(within(game).getByRole("button", { name: "Save" }));
    await act(() => tick(10));
    expect(calls.find((c) => c.name === "hubRequest")!.args[0]).toEqual({ type: "hub.project.update", projectId: "game", idleMinutes: 30, settings: { builder: true, effort: "high" } });
    window.confirm = () => true;
    fireEvent.click(within(game).getByRole("button", { name: "Stop" }));
    await act(() => tick(10));
    expect(calls.at(-1)!.args[0]).toEqual({ type: "hub.project.stop", projectId: "game" });
  });

  it("invites with projects and roles and gives the message to send", async () => {
    const { api, calls } = hubApi({ hub: owner() }, (m) =>
      m.type === "hub.invite.create" ? { type: "hub.invite", id: "i", replyTo: "x", code: "ABCD-EF12", name: "Sam", expiresAt: new Date(Date.now() + 86_400_000).toISOString() } : { type: "ok", id: "o", replyTo: "x" },
    );
    await show(api);
    fireEvent.click(screen.getByRole("button", { name: "Hub" }));
    fireEvent.click(screen.getByRole("button", { name: "Users" }));
    fireEvent.change(screen.getByLabelText("Their name"), { target: { value: "Sam" } });
    fireEvent.change(screen.getByLabelText("Role on Tool"), { target: { value: "owner" } });
    fireEvent.click(screen.getByRole("button", { name: "Create invite" }));
    await act(() => tick(10));
    expect(calls.find((c) => c.name === "hubRequest")!.args[0]).toEqual({ type: "hub.invite.create", name: "Sam", grants: [{ projectId: "tool", role: "owner" }] });
    expect(screen.getByText(/Host: 100.1.2.3 · Code: ABCD-EF12/)).toBeTruthy();
  });

  it("sets access in the grid; the hub owner owns everything", async () => {
    const { api, calls } = hubApi({ hub: owner() });
    await show(api);
    fireEvent.click(screen.getByRole("button", { name: "Hub" }));
    fireEvent.click(screen.getByRole("button", { name: "Access" }));
    expect(screen.getAllByText("owner (hub owner)")).toHaveLength(2);
    expect(screen.getByLabelText("Bob on Game")).toHaveProperty("value", "developer");
    fireEvent.change(screen.getByLabelText("Bob on Game"), { target: { value: "" } });
    await act(() => tick(10));
    expect(calls.find((c) => c.name === "hubRequest")!.args[0]).toEqual({ type: "hub.access.set", personId: 2, projectId: "game", role: null });
  });
});

describe("the PC and the phone (client 0007)", () => {
  it("shows 'in use on your phone' with what waits for this PC, and Use here", async () => {
    const { api, calls } = hubApi({
      hub: hubState({ connection: "refused", elsewhere: "phone", refusedMessage: "in use on your phone", pcWaiting: [{ projectId: "game", name: "Game", count: 2 }] }),
    });
    await show(api);
    expect(screen.getByRole("heading", { name: "In use on your phone" })).toBeTruthy();
    expect(within(screen.getByLabelText("Waiting for this PC")).getByText("2 things wait for this PC")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Use here" }));
    expect(calls.some((c) => c.name === "useHere")).toBe(true);
  });

  it("adds a phone from Settings with a QR code and a countdown", async () => {
    const base = hubApi({ hub: hubState({ phones: { url: "https://pc.tail.ts.net/", ready: true, hint: null } }) });
    const api = new Proxy(base.api, {
      get: (t, name: string) =>
        name === "pairPhone"
          ? () => Promise.resolve({ code: "ABCD-1234", url: "https://pc.tail.ts.net/m/#pair=ABCD-1234", expiresAt: new Date(Date.now() + 600_000).toISOString() })
          : (t as unknown as Record<string, unknown>)[name],
    });
    await show(api);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const card = screen.getByLabelText("Phone");
    fireEvent.click(within(card).getByRole("button", { name: "Add a phone" }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 200));
    });
    expect(within(card).getByAltText("QR code to pair your phone")).toBeTruthy();
    expect(within(card).getByText("ABCD-1234")).toBeTruthy();
    expect(within(card).getByText(/Valid for (9:5\d|10:00), once/)).toBeTruthy();
  });

  it("on the phone: the drawer has no Commands or Changes, and Questions lists what waits for the PC", async () => {
    const s = new Session(new FakeTransport());
    s.welcomed({ type: "welcome", id: "w", developer: { name: "Bob", role: "developer" }, status: { state: "running", online: [] } } as never);
    s.handle({ type: "status", id: "s", state: "running", online: [], waitingForPc: [{ kind: "command", title: "run-game", reason: "try the pottery wheel", since: new Date().toISOString(), yours: true }] } as never);
    const { api } = fakeApi(s, { platform: "phone", phone: { lock: "open", error: null, notifications: "default", installed: true, open: null } });
    await show(api);
    expect(screen.getByRole("button", { name: "Menu" })).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "Sections" });
    expect(within(nav).queryByRole("button", { name: /^Commands/ })).toBeNull();
    expect(within(nav).queryByRole("button", { name: /^Changes/ })).toBeNull();
    expect(within(screen.getByLabelText("Waiting for your PC")).getByText("run-game")).toBeTruthy();
  });

  it("on the phone: asks for the fingerprint before anything shows", async () => {
    const { api, calls } = hubApi({ platform: "phone", phone: { lock: "locked", error: null, notifications: "default", installed: true, open: null } });
    await show(api);
    expect(screen.queryByRole("heading", { name: "Your projects" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(calls.some((c) => c.name === "unlock")).toBe(true);
  });

  it("on the phone: says why it can't reach the hub (Tailscale), before and after signing in", async () => {
    const phone = { lock: "open" as const, error: null, notifications: "granted" as const, installed: true, open: null };
    const before = hubApi({ platform: "phone", phone, hub: { ...hubState(), person: null, connection: "offline", retryInMs: 4000, address: "wss://pc.tail.ts.net/ws" } });
    await show(before.api);
    expect(screen.getByRole("status").textContent).toBe("Can't reach the hub at pc.tail.ts.net. Check that Tailscale is connected on this phone; Huddle keeps trying (again in 4 s).");
    expect(screen.getByRole("button", { name: "Try now" })).toBeTruthy();
    cleanup();
    const after = hubApi({ platform: "phone", phone, hub: { ...hubState(), connection: "offline", address: "wss://pc.tail.ts.net/ws" } });
    await show(after.api);
    expect(screen.getByRole("status").textContent).toContain("Check that Tailscale is connected on this phone");
    expect(screen.getByRole("heading", { name: "Your projects" })).toBeTruthy(); // the app stays, with the banner
  });

  it("on the phone: the lock covers the open app, which keeps its page", async () => {
    const { s } = connected("owner");
    const phone = { lock: "open" as const, error: null, notifications: "granted" as const, installed: true, open: null };
    const { api } = fakeApi(s, { platform: "phone", phone });
    let snap = await api.snapshot();
    const listeners = new Set<(x: Snapshot) => void>();
    window.huddle = new Proxy(api, {
      get: (t, name: string) =>
        name === "snapshot" ? async () => snap : name === "onSnapshot" ? (l: (x: Snapshot) => void) => (listeners.add(l), () => listeners.delete(l)) : (t as unknown as Record<string, unknown>)[name],
    });
    render(<App />);
    await act(() => tick(10));
    fireEvent.click(screen.getByRole("button", { name: "Messages" }));
    expect(screen.getByRole("heading", { name: "Messages", hidden: true })).toBeTruthy();
    snap = { ...snap, phone: { ...phone, lock: "locked" } };
    await act(async () => listeners.forEach((l) => l(snap)));
    expect(screen.getByRole("button", { name: "Unlock" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Messages" })).toBeNull(); // under the lock, out of reach
    snap = { ...snap, phone };
    await act(async () => listeners.forEach((l) => l(snap)));
    expect(screen.queryByRole("button", { name: "Unlock" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Messages", hidden: true })).toBeTruthy(); // still on Messages
  });

  it("on the phone: Planning shows the topics and plan, then one thing at a time; ▲ ▼ reorder", async () => {
    const { s, t } = planningHost("owner");
    await act(async () => {
      s.welcomed(welcome("owner"));
      await tick(20);
    });
    await show(fakeApi(s, { platform: "phone", phone: { lock: "open", error: null, notifications: "granted", installed: true, open: null } }).api);
    fireEvent.click(screen.getByRole("button", { name: "Planning" }));
    await act(() => tick(20));
    const order = screen.getByRole("list", { name: "Plan order" });
    const [villager] = within(order).getAllByRole("listitem");
    expect(villager!.getAttribute("draggable")).toBe("false");
    expect(villager!.querySelector(".grip")).toBeNull();
    expect(screen.queryByRole("button", { name: "‹ Topics and plan" })).toBeNull();
    fireEvent.click(within(order).getByRole("button", { name: "Move Villager AI down" }));
    await act(() => tick(10));
    expect(t.last("plan.reorder")).toMatchObject({ keys: ["plan/languages", "product/0003"] });
    fireEvent.click(within(order).getAllByRole("button")[0]!);
    await act(() => tick(20));
    expect(screen.queryByRole("list", { name: "Plan order" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "‹ Topics and plan" }));
    expect(screen.getByRole("list", { name: "Plan order" })).toBeTruthy();
  });
});

describe("agent activity (client 0008)", () => {
  const doc = "mod/features/0008-offline-life/README.md";
  const agentsMsg = (owner: boolean) => ({
    type: "agents" as const,
    id: "a",
    replyTo: "x",
    agents: [],
    feature: doc,
    notes: [{ feature: doc, at: now, text: "Mind hooks done; starting the catch-up" }],
    ...(owner ? { steps: [{ agent: "builder" as const, at: now, text: "edited Needs.java (+40 −3)" }], runs: [{ agent: "builder" as const, feature: doc, startedAt: now, tokensIn: 12000, tokensOut: 3400, cost: 1.25 }] } : {}),
  });
  function withBuilder(role: "owner" | "developer", lastStepAgoMs = 1000) {
    const c = planningHost(role);
    const base = c.t.reply!;
    c.t.reply = (m) => (m.type === "agents.get" ? agentsMsg(role === "owner") : base(m));
    const since = new Date(Date.now() - 600_000).toISOString();
    c.s.handle({
      type: "status",
      id: "s",
      state: "running",
      online: [],
      agents: [{ agent: "builder", state: "working", feature: doc, since, lastStep: { text: "edited Needs.java (+40 −3)", at: new Date(Date.now() - lastStepAgoMs).toISOString() } }],
    } as never);
    return c;
  }

  it("shows the builder's step in the status bar, and 'thinking' when it's quiet", async () => {
    const { s } = withBuilder("developer");
    await show(fakeApi(s).api);
    expect(screen.getByRole("button", { name: /Builder: edited Needs\.java \(\+40 −3\) · 0008 offline life/ })).toBeTruthy();
    cleanup();
    const quiet = withBuilder("developer", 180_000);
    await show(fakeApi(quiet.s).api);
    expect(screen.getByRole("button", { name: /Builder: thinking \(3 min since the last step\)/ })).toBeTruthy();
  });

  it("opens the panel: developers see the notes, owners also the steps and usage", async () => {
    const dev = withBuilder("developer");
    await show(fakeApi(dev.s).api);
    fireEvent.click(screen.getByRole("button", { name: /^Builder:/ }));
    await act(() => tick(10));
    const panel = screen.getByRole("dialog", { name: "Agents" });
    expect(within(panel).getByText(/Mind hooks done/)).toBeTruthy();
    expect(within(panel).queryByRole("heading", { name: "Steps" })).toBeNull();
    expect(within(panel).queryByRole("heading", { name: "Usage" })).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Agents" })).toBeNull();
    cleanup();
    const owner = withBuilder("owner");
    await show(fakeApi(owner.s).api);
    fireEvent.click(screen.getByRole("button", { name: /^Builder:/ }));
    await act(() => tick(10));
    const p2 = screen.getByRole("dialog", { name: "Agents" });
    expect(within(p2).getByRole("heading", { name: "Steps" })).toBeTruthy();
    expect(within(p2).getAllByText(/edited Needs\.java/).length).toBeGreaterThan(0);
    expect(within(p2).getByText(/12,000 in, 3,400 out · \$1.25/)).toBeTruthy();
    expect(owner.t.last("agents.get")).toBeTruthy();
  });

  it("marks the feature being built in Progress, with its notes a click away", async () => {
    const { s, t } = withBuilder("developer");
    // The overview's documents for mod/0008 point at the builder's feature.
    const base = t.reply!;
    t.reply = (m) => (m.type === "overview.get" ? { type: "overview", id: "o", replyTo: "x", features: FEATURES.map((f) => (f.key === "mod/0008" ? { ...f, docs: [doc] } : f)), order: ["product/0003"], building: false } : base(m));
    await s.refreshOverview();
    await show(fakeApi(s).api);
    fireEvent.click(screen.getByRole("button", { name: "Progress" }));
    expect(within(screen.getByRole("button", { name: /Villager AI/ })).getByText("Building")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Villager AI/ }));
    fireEvent.click(screen.getByRole("button", { name: /mod\/0008 Offline life/ }));
    fireEvent.click(screen.getByRole("button", { name: "Progress notes" }));
    await act(() => tick(10));
    expect(within(screen.getByRole("dialog", { name: "Agents" })).getByText(/Mind hooks done/)).toBeTruthy();
    expect(t.last("agents.get")).toMatchObject({ feature: doc });
  });

  it("shows 'Building' on the project card", async () => {
    const hub: HubState = {
      address: "ws://100.1.2.3:7420/ws",
      connection: "connected",
      person: { id: 1, name: "Bob", hubOwner: false },
      projects: [{ id: "game", name: "Game", role: "developer", state: "running", waiting: 0, activity: "building" }],
      drafts: [],
      view: null,
      current: null,
      notice: null,
      newApp: null,
      devices: [],
      phones: null,
    };
    await show(fakeApi(null, { phase: "picker", hub }).api);
    expect(within(screen.getByRole("listitem")).getByText("Building")).toBeTruthy();
  });
});

describe("build jobs (client 0008 decision 7)", () => {
  it("says why a job failed and opens to the end of its output", async () => {
    const { s, t } = connected("owner");
    t.reply = (m) =>
      m.type === "jobs.list"
        ? {
            type: "jobs",
            id: "j",
            replyTo: "x",
            jobs: [
              { id: 3, queuedBy: "builder", what: "gradlew test", state: "done", queuedAt: now, exitCode: 1, tail: "OfflineLifeTest > earlierHungerIsNotFedForFree() FAILED\n53 tests completed, 1 failed" },
              { id: 4, queuedBy: "builder", what: "gradlew runGameTestServer", state: "running", queuedAt: now, exitCode: null },
            ],
          }
        : m.type === "messages.history"
          ? { type: "messages", id: "m", replyTo: "x", entries: [] }
          : { type: "ok", id: "r", replyTo: "x" };
    await show(fakeApi(s).api);
    fireEvent.click(screen.getByRole("button", { name: /^Owner/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Build( jobs)?$/ }));
    await act(() => tick(10));
    expect(screen.getByText("1 test failed: earlierHungerIsNotFedForFree")).toBeTruthy();
    expect(screen.getByText(/53 tests completed, 1 failed/)).toBeTruthy(); // inside the closed <details>, in the page
    expect(screen.getByText("The output shows here when it's done.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });
});

describe("questions while building (client 0008 decision 8)", () => {
  it("shows what's being built instead of an empty batch button", async () => {
    const { s } = connected();
    s.handle({ type: "status", id: "s", state: "running", online: [], agents: [{ agent: "builder", state: "working", feature: "mod/features/0008-offline-life/README.md", since: now, lastStep: { text: "ran gradlew test", at: new Date().toISOString() } }] } as never);
    await show(fakeApi(s).api);
    expect(screen.getByRole("heading", { name: "Building 0008 offline life" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Get next question batch" })).toBeNull();
    // Questions waiting: the button is back.
    await act(async () => s.handle({ type: "waiting", id: "w", count: 2, topics: 1 } as never));
    expect(screen.getByRole("button", { name: "Get next question batch" })).toBeTruthy();
  });
});
