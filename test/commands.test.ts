// Client 0003 tests: commands from the host (approve once / always / decline, a changed
// command asks again, output, files, result, cancel, results kept while offline) and
// recommended changes (the screens are tested in screens.test.tsx).
import { describe, expect, it } from "vitest";
import { Session } from "../src/core/session.js";
import { command, FakeTransport, FakeWorkspace, MemoryAllowList, tick } from "./fakes.js";

function setup() {
  const t = new FakeTransport();
  const ws = new FakeWorkspace();
  const allow = new MemoryAllowList();
  const s = new Session(t, null, { workspace: ws, host: "ws://h/ws", allowList: allow });
  s.welcomed({ type: "welcome", id: "w", replyTo: "h", developer: { name: "Adrian", role: "developer" }, status: { state: "running", online: [] }, restore: {} });
  t.sent.splice(0); // the history request after the welcome
  return { t, ws, allow, s };
}

describe("commands (client 0003)", () => {
  it("asks first; once runs it at the host's commit and sends output, files and the result", async () => {
    const { t, ws, s } = setup();
    s.handle(command(1, { files: ["latest.log", "missing.log"] }));
    expect(s.getState().commands[0]!.phase).toBe("asking");
    expect(ws.runs).toHaveLength(0);
    await s.decideCommand(1, "once");
    expect(t.sent[0]).toEqual({ type: "command.decision", commandId: 1, decision: "once" });
    expect(ws.prepared).toEqual(["a".repeat(40)]);
    expect(ws.runs).toEqual([{ run: "gradlew runClient", cwd: "mod" }]);
    expect(t.last("command.output")!.chunk).toBe("line 1\nline 2\n");
    expect(t.last("command.file")).toMatchObject({ path: "latest.log", size: 3, data: Buffer.from("log").toString("base64") });
    expect(t.last("command.result")).toEqual({ type: "command.result", commandId: 1, exitCode: 0, tail: "line 1\nline 2", skipped: [{ path: "missing.log", why: "not there" }] });
    expect(s.getState().commands[0]).toMatchObject({ phase: "done", result: "Finished with exit code 0. Sent 1 file(s). Not sent: missing.log." });
    s.dismissCommand(1);
    expect(s.getState().commands).toHaveLength(0);
  });

  it("always allows a named command until its text changes; one-offs always ask", async () => {
    const { t, ws, allow, s } = setup();
    s.handle(command(1));
    await s.decideCommand(1, "always");
    expect(allow.map).toEqual({ "run-game": "gradlew runClient" });
    s.handle(command(2));
    await tick();
    expect(t.last("command.decision")).toEqual({ type: "command.decision", commandId: 2, decision: "always" });
    expect(ws.runs).toHaveLength(2);
    s.handle(command(3, { run: "gradlew runClient --debug" }));
    await tick();
    expect(s.getState().commands.find((c) => c.msg.commandId === 3)).toMatchObject({ phase: "asking", changedFrom: "gradlew runClient" });
    s.handle(command(4, { name: undefined, run: "rm -rf x" }));
    await tick();
    expect(s.getState().commands.find((c) => c.msg.commandId === 4)!.phase).toBe("asking");
  });

  it("declines with a reason; tells the host about put-aside changes; the host can cancel", async () => {
    const { t, ws, s } = setup();
    s.handle(command(1));
    await s.decideCommand(1, "declined", "busy");
    expect(t.last("command.decision")).toEqual({ type: "command.decision", commandId: 1, decision: "declined", reason: "busy" });
    expect(s.getState().commands).toHaveLength(0);
    ws.stash = "the codebase";
    ws.hold = true;
    s.handle(command(2));
    const running = s.decideCommand(2, "once");
    await tick();
    expect(s.getState().commands[0]!.phase).toBe("running");
    expect(s.getState().notices.at(-1)!.text).toContain("put aside: the codebase");
    s.handle({ type: "command.cancel", id: "x", commandId: 2 });
    await running;
    expect(t.last("command.result")).toMatchObject({ commandId: 2, exitCode: null, error: "cancelled", stashed: "the codebase" });
  });

  it("keeps the result while offline and sends it when the host is back", async () => {
    const { t, ws, s } = setup();
    ws.hold = true;
    s.handle(command(1));
    const running = s.decideCommand(1, "once");
    await tick();
    t.reply = () => Promise.reject(new Error("not connected"));
    ws.finish();
    await running;
    expect(t.sent.filter((m) => m.type === "command.result")).toHaveLength(1); // tried once
    t.reply = () => ({ type: "ok", id: "r", replyTo: "x" });
    s.welcomed({ type: "welcome", id: "w2", replyTo: "h", developer: { name: "Adrian", role: "developer" }, status: { state: "running", online: [] }, restore: {} });
    await tick();
    expect(t.sent.filter((m) => m.type === "command.result")).toHaveLength(2);
  });

  it("sends local changes as a recommended change and shows the outcome", async () => {
    const { t, ws, s } = setup();
    t.reply = () => ({ type: "ok", id: "r", replyTo: "x", ref: 4 });
    await s.recommend("a shorter name");
    expect(t.last("recommendation")).toEqual({ type: "recommendation", base: "f".repeat(40), diff: ws.diffResult.diff, note: "a shorter name" });
    expect(s.getState().notices.at(-1)!.text).toContain("Recommendation 4 sent");
    s.handle({ type: "recommendation.outcome", id: "o", recommendationId: 4, accepted: false, reason: "already done" });
    expect(s.getState().notices.at(-1)!.text).toBe("Your recommendation 4 wasn't taken: already done");
    ws.diffResult = { ...ws.diffResult, diff: "" };
    await s.recommend("nothing");
    expect(s.getState().notices.at(-1)!.text).toContain("no local changes");
  });
});

