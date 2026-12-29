// Screen tests (client 0002 "Testing"): keys pressed into the Ink app, frames checked.
import { render } from "ink-testing-library";
import React from "react";
import { describe, expect, it } from "vitest";
import { Session } from "../src/session.js";
import { App } from "../src/ui/App.js";
import { batch, FakeTransport, KEY, question, tick } from "./fakes.js";

function setup(role: "owner" | "developer" = "developer") {
  const t = new FakeTransport();
  const s = new Session(t);
  const ui = render(<App session={s} />);
  s.welcomed({
    type: "welcome",
    id: "w",
    replyTo: "h",
    developer: { name: "Adrian", role },
    status: { state: "running", online: [{ name: "Puya", role: "owner" }, { name: "Adrian", role }] },
    restore: {},
  });
  return { t, s, ui };
}

async function press(ui: ReturnType<typeof render>, ...keys: string[]) {
  await tick();
  for (const k of keys) {
    ui.stdin.write(k);
    await tick();
  }
}

describe("idle screen (decision 2)", () => {
  it("shows the waiting count, host status and who's online; g gets a batch", async () => {
    const { t, s, ui } = setup();
    s.handle({ type: "waiting", id: "1", count: 3, topics: 2 });
    await tick();
    const f = ui.lastFrame()!;
    expect(f).toContain("3 questions waiting (2 topics)");
    expect(f).toContain("host running");
    expect(f).toContain("online: Puya (owner), Adrian");
    expect(f).toContain("[g] Get next question batch");
    expect(f).not.toContain("[o] Owner");
    t.reply = () => batch(1, [question(5)]);
    await press(ui, "g");
    expect(t.last("batch.request")).toBeTruthy();
    expect(ui.lastFrame()).toContain("Question 5?");
  });

  it("shows host offline while it's away", async () => {
    const { s, ui } = setup();
    s.disconnected(4000);
    await tick();
    expect(ui.lastFrame()).toContain("host offline, retrying in 4 s");
  });
});

describe("batch tabs and review (decision 1)", () => {
  it("pre-selects the recommendation, moves with arrows, chooses with Enter and submits from the review page", async () => {
    const { t, s, ui } = setup();
    s.handle(batch(1, [question(1), question(2)]));
    await tick();
    let f = ui.lastFrame()!;
    expect(f).toContain("Q1 ✓");
    expect(f).toContain("(•) Yes (Recommended)");
    expect(f).toContain("the usual way");
    await press(ui, KEY.down, KEY.enter); // Q1: No, then on to Q2
    expect(ui.lastFrame()).toContain("Question 2?");
    await press(ui, KEY.right); // review
    f = ui.lastFrame()!;
    expect(f).toContain("Q1 Question 1? → No");
    expect(f).toContain("Q2 Question 2? → Yes");
    await press(ui, KEY.down, KEY.enter); // Submit and get next batch
    expect(t.last("batch.answers")).toMatchObject({ batchId: 1, next: true, answers: [{ questionId: 1, choices: [1] }, { questionId: 2, choices: [0] }] });
  });

  it("writes a multi-line Other answer", async () => {
    const { t, s, ui } = setup();
    s.handle(batch(1, [question(1)]));
    await tick();
    await press(ui, KEY.up, KEY.enter); // up wraps to "Other…"
    expect(ui.lastFrame()).toContain("Other answer for Q1");
    await press(ui, "first line", KEY.enter, "second", KEY.ctrlD);
    expect(ui.lastFrame()).toContain("Review"); // moved on
    await press(ui, KEY.enter);
    expect(t.last("batch.answers")!.answers[0]).toEqual({ kind: "answer", questionId: 1, choices: [], other: "first line\nsecond" });
  });

  it("ticks several options with Space in a multi-select question", async () => {
    const { t, s, ui } = setup();
    s.handle(batch(1, [question(1, { multiSelect: true })]));
    await tick();
    await press(ui, KEY.down, " ", KEY.down, " ");
    expect(ui.lastFrame()).toContain("[x] Maybe");
    await press(ui, KEY.right, KEY.enter);
    expect(t.last("batch.answers")!.answers[0]).toMatchObject({ choices: [0, 1, 2] });
  });

  it("skips with a reason and passes without one; review blocks nothing then", async () => {
    const { t, s, ui } = setup();
    s.handle(batch(1, [question(1), question(2)]));
    await tick();
    await press(ui, "s");
    expect(ui.lastFrame()).toContain("Skip Q1");
    await press(ui, KEY.enter); // empty reason: not accepted
    expect(ui.lastFrame()).toContain("Skip Q1");
    await press(ui, "check the code", KEY.enter);
    await press(ui, "p", KEY.enter); // Q2: pass, no reason
    expect(ui.lastFrame()).toContain("Q2 Question 2? → ask someone else");
    await press(ui, KEY.enter);
    expect(t.last("batch.answers")!.answers).toEqual([
      { kind: "skip", questionId: 1, reason: "check the code" },
      { kind: "pass", questionId: 2 },
    ]);
  });

  it("asks the lead about a question and shows the reply in place", async () => {
    const { t, s, ui } = setup();
    s.handle(batch(1, [question(1)]));
    await tick();
    await press(ui, "c", "Which module?", KEY.ctrlD);
    expect(t.last("question.clarify")).toEqual({ type: "question.clarify", batchId: 1, questionId: 1, text: "Which module?" });
    expect(ui.lastFrame()).toContain("Waiting for the lead…");
    s.handle({ type: "batch.updated", id: "u", batchId: 1, question: question(1, { clarifications: [{ id: 4, text: "Which module?", reply: "Networking." }] }) });
    await tick();
    expect(ui.lastFrame()).toContain("Lead: Networking.");
  });

  it("shows a handed-on question's context", async () => {
    const { s, ui } = setup();
    const related = [{ answerId: 3, questionId: 2, question: "Which engine?", answer: "SQLite", by: "Puya", at: new Date().toISOString() }];
    s.handle(batch(1, [question(1, { context: { note: "Handed on from Eve: no answer within 60 min", related } })]));
    await tick();
    const f = ui.lastFrame()!;
    expect(f).toContain("Handed on from Eve");
    expect(f).toContain("Which engine? → SQLite (Puya)");
  });
});

describe("message to the lead (decision 4)", () => {
  it("is available on the idle screen and in a batch", async () => {
    const { t, s, ui } = setup();
    await press(ui, "m", "Shouldn't we", KEY.enter, "discuss saving?", KEY.ctrlD);
    expect(t.last("lead.message")).toEqual({ type: "lead.message", text: "Shouldn't we\ndiscuss saving?" });
    s.handle(batch(1, [question(9)]));
    await tick();
    await press(ui, "m", "About this one", KEY.ctrlD);
    expect(t.last("lead.message")).toEqual({ type: "lead.message", text: "About this one", questionId: 9 });
  });
});

describe("collisions and the owner screen", () => {
  const view = (by: string, answer: string, answerId: number) => ({ answerId, questionId: answerId, question: "Storage?", answer, by, at: new Date().toISOString() });

  it("a side keeps theirs, takes the other or leaves it to the owner", async () => {
    const { t, s, ui } = setup();
    s.handle({ type: "collision", id: "c", collisionId: 2, note: "JSON vs SQLite", role: "side", a: view("Adrian", "JSON", 1), b: view("Puya", "SQLite", 2) });
    await tick();
    expect(ui.lastFrame()).toContain("Your answer collides");
    await press(ui, "2");
    expect(t.last("collision.choice")).toEqual({ type: "collision.choice", collisionId: 2, choice: "theirs" });
    expect(ui.lastFrame()).toContain("No questions waiting");
  });

  it("the owner decides, and runs commands on the owner screen", async () => {
    const { t, s, ui } = setup("owner");
    s.handle({ type: "collision", id: "c", collisionId: 3, note: "n", role: "owner", a: view("Adrian", "JSON", 1), b: view("Eve", "SQLite", 2) });
    await tick();
    await press(ui, "3", "Both, behind a setting", KEY.ctrlD);
    expect(t.last("collision.decide")).toEqual({ type: "collision.decide", collisionId: 3, text: "Both, behind a setting" });
    await tick();
    t.reply = () => ({ type: "activity", id: "a", replyTo: "x", entries: [{ at: new Date().toISOString(), kind: "answered", developer: "Adrian", questionId: 1, text: "Yes" }] });
    await press(ui, "o", "activity", KEY.enter);
    expect(ui.lastFrame()).toMatch(/answered\s+Adrian Q1\s+Yes/);
    await press(ui, KEY.esc);
    expect(ui.lastFrame()).toContain("[o] Owner");
  });
});

describe("approvals (host 0003 decision 4)", () => {
  it("the owner approves, or declines with a reason", async () => {
    const { t, s, ui } = setup("owner");
    s.handle({ type: "approval", id: "p", approvalId: 4, requestedBy: "builder", what: "push the release tag 26.3-0.2.0", why: "the feature is confirmed" });
    s.handle({ type: "approval", id: "q", approvalId: 5, requestedBy: "lead", what: "push the docs", why: "after a batch" });
    await tick();
    expect(ui.lastFrame()).toContain("The builder asks for your approval");
    expect(ui.lastFrame()).toContain("push the release tag 26.3-0.2.0");
    await press(ui, "1");
    expect(t.last("approval.decision")).toEqual({ type: "approval.decision", approvalId: 4, approve: true });
    await tick();
    expect(ui.lastFrame()).toContain("The lead asks for your approval");
    await press(ui, "2", "not yet", KEY.ctrlD);
    expect(t.last("approval.decision")).toEqual({ type: "approval.decision", approvalId: 5, approve: false, note: "not yet" });
    await tick();
    expect(ui.lastFrame()).toContain("[o] Owner");
  });
});
