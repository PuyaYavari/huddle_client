import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Session } from "../src/core/session.js";
import { batch, FakeTransport, question } from "./fakes.js";

describe("session", () => {
  it("chooses nothing for the developer (client 0004 decision 13); submits once every question is handled", async () => {
    const t = new FakeTransport();
    const s = new Session(t);
    s.handle(batch(1, [question(10), question(11, { multiSelect: true })]));
    expect(s.getState().batch!.drafts).toEqual({});
    expect(s.canSubmit()).toBe(false);
    expect(await s.submit(false)).toBe(false);
    s.setDraft(10, { kind: "answer", choices: [0] });
    s.setDraft(11, { kind: "answer", choices: [0, 2], other: "and\nmore" });
    expect(await s.submit(true)).toBe(true);
    expect(t.last("batch.answers")).toEqual({
      type: "batch.answers",
      batchId: 1,
      next: true,
      answers: [
        { kind: "answer", questionId: 10, choices: [0] },
        { kind: "answer", questionId: 11, choices: [0, 2], other: "and\nmore" },
      ],
    });
    expect(s.getState().batch).toBeNull();
  });

  it("needs a reason to skip; a pass reason is optional", async () => {
    const t = new FakeTransport();
    const s = new Session(t);
    s.handle(batch(1, [question(1), question(2)]));
    s.setDraft(1, { kind: "skip", reason: "  " });
    expect(s.canSubmit()).toBe(false);
    s.setDraft(1, { kind: "skip", reason: "need to check" });
    s.setDraft(2, { kind: "pass" });
    await s.submit(false);
    expect(t.last("batch.answers")!.answers).toEqual([
      { kind: "skip", questionId: 1, reason: "need to check" },
      { kind: "pass", questionId: 2 },
    ]);
  });

  it("keeps typed answers on disk and restores them for the same batch after a restart", () => {
    const file = join(mkdtempSync(join(tmpdir(), "huddle-drafts-")), "drafts.json");
    const s1 = new Session(new FakeTransport(), file);
    s1.handle(batch(7, [question(1)]));
    s1.setDraft(1, { kind: "answer", choices: [], other: "half typed" });
    const s2 = new Session(new FakeTransport(), file);
    s2.handle(batch(7, [question(1)]));
    expect(s2.getState().batch!.drafts[1]).toEqual({ kind: "answer", choices: [], other: "half typed" });
  });

  it("fills an unsent answer in again when the question comes back in another batch, unless it changed (client 0002 decision 5)", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "huddle-drafts-")), "drafts.json");
    const s1 = new Session(new FakeTransport(), file);
    s1.handle(batch(14, [question(27), question(28)]));
    s1.setDraft(27, { kind: "answer", choices: [1] });
    s1.setDraft(28, { kind: "answer", choices: [2] });
    s1.handle({ type: "batch.withdrawn", id: "w", batchId: 14, questionIds: [27, 28], reason: "no answer within 60 min" });
    expect(JSON.parse(readFileSync(file, "utf8")).drafts).toEqual({}); // nothing open: no dot in the switcher
    const t = new FakeTransport();
    const s2 = new Session(t, file);
    s2.handle(batch(15, [question(27), question(28, { text: "Rewritten?" })]));
    expect(s2.getState().batch!.drafts).toEqual({ 27: { kind: "answer", choices: [1] } });
    // Once sent it's forgotten.
    await s2.stopBatch();
    const s3 = new Session(new FakeTransport(), file);
    s3.handle(batch(16, [question(27)]));
    expect(s3.getState().batch!.drafts).toEqual({});
  });

  it("doesn't fill a skip in again when the question is back before the submit reply, and keeps drafts when sending fails", async () => {
    const t = new FakeTransport();
    const s = new Session(t);
    s.handle(batch(1, [question(1)]));
    s.setDraft(1, { kind: "skip", reason: "later" });
    t.reply = () => {
      throw new Error("offline");
    };
    await s.submit(false);
    s.handle(batch(1, [question(1)])); // reconnected: the same batch
    expect(s.getState().batch!.drafts[1]).toEqual({ kind: "skip", reason: "later" });
    t.reply = () => {
      s.handle(batch(2, [question(1)]));
      return { type: "ok", id: "o", replyTo: "x" };
    };
    await s.submit(true);
    expect(s.getState().batch).toMatchObject({ batchId: 2, drafts: {} });
  });

  it("restores drafts saved by 0.7.0 for the same batch only", () => {
    const file = join(mkdtempSync(join(tmpdir(), "huddle-drafts-")), "drafts.json");
    for (const [id, kept] of [[7, true], [8, false]] as const) {
      writeFileSync(file, JSON.stringify({ batchId: 7, drafts: { 1: { kind: "pass" } } }));
      const s = new Session(new FakeTransport(), file);
      s.handle(batch(id, [question(1)]));
      expect(s.getState().batch!.drafts[1]).toEqual(kept ? { kind: "pass" } : undefined);
    }
  });


  it("drops withdrawn questions, resets a draft whose options changed, and shows the lead's replies", () => {
    const s = new Session(new FakeTransport());
    s.handle(batch(1, [question(1), question(2)]));
    s.setDraft(1, { kind: "answer", choices: [2] });
    s.handle({ type: "batch.updated", id: "u", batchId: 1, question: question(1, { options: [{ label: "A" }, { label: "B" }], clarifications: [{ id: 1, text: "?", reply: "This one." }] }) });
    expect(s.getState().batch!.drafts[1]).toBeUndefined();
    expect(s.getState().notices.at(-1)!.text).toContain("This one.");
    s.handle({ type: "batch.withdrawn", id: "w", batchId: 1, questionIds: [2], reason: "handed on" });
    expect(s.getState().batch!.questions.map((q) => q.id)).toEqual([1]);
    s.handle({ type: "batch.withdrawn", id: "w2", batchId: 1, questionIds: [1], reason: "handed on" });
    expect(s.getState().batch).toBeNull();
    s.handle({ type: "clarification.reply", id: "c", clarificationId: 1, questionId: 4, question: "Q?", text: "Will it count?", reply: "Yes." });
    expect(s.getState().notices.at(-1)).toMatchObject({ kind: "lead", text: 'The lead replied about Q4 ("Will it count?"): Yes.' });
    s.handle({ type: "lead.reply", id: "l", messageId: 1, message: "hello", reply: "hi" });
    expect(s.getState().notices.at(-1)).toMatchObject({ kind: "lead", text: 'The lead replied to "hello": hi' });
  });

  it("keeps the next batch when it arrives right behind the submit reply", async () => {
    const t = new FakeTransport();
    const s = new Session(t);
    s.handle(batch(1, [question(1)]));
    s.setDraft(1, { kind: "answer", choices: [1] });
    t.reply = (m) => {
      if (m.type === "batch.answers") s.handle(batch(2, [question(2)])); // arrives before the reply is processed
      return { type: "ok", id: "o", replyTo: "x" };
    };
    await s.submit(true);
    expect(s.getState().batch!.batchId).toBe(2);
  });

  it("stops: sends what's handled and leaves the rest to the host (client 0004 decision 14)", async () => {
    const t = new FakeTransport();
    const s = new Session(t);
    s.handle(batch(3, [question(1), question(2), question(3)]));
    s.setDraft(1, { kind: "answer", choices: [1] });
    s.setDraft(2, { kind: "skip", reason: "" }); // not finished: given back
    expect(await s.stopBatch()).toBe(true);
    expect(t.last("batch.answers")).toEqual({ type: "batch.answers", batchId: 3, next: false, stop: true, answers: [{ kind: "answer", questionId: 1, choices: [1] }] });
    expect(s.getState().batch).toBeNull();
    expect(s.getState().notices.at(-1)!.text).toBe("Stopped: 1 sent, 2 given back for later or for someone else.");
  });
});
