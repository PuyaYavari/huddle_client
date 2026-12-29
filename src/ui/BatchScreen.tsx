// A batch as tabs, one question at a time, then a review page with Submit and
// Submit and get next batch (client 0002 decision 1, product decision 21).
import { Box, Text, useInput } from "ink";
import React, { useState } from "react";
import type { QuestionView } from "@huddle/protocol";
import { describeDraft, draftComplete, type BatchState, type Draft, type Session } from "../session.js";
import { TextBox } from "./TextBox.js";

type Mode = null | "other" | "skip" | "pass" | "clarify" | "message";

export function BatchScreen({ session, batch, busy }: { session: Session; batch: BatchState; busy: boolean }) {
  const count = batch.questions.length;
  const [tab, setTab] = useState(0);
  const [cursors, setCursors] = useState<Record<number, number>>({});
  const [mode, setMode] = useState<Mode>(null);
  const [reviewChoice, setReviewChoice] = useState(0); // 0: Submit, 1: Submit and get next batch
  const onReview = tab >= count;
  const q = onReview ? null : batch.questions[Math.min(tab, count - 1)]!;
  const draft = q ? batch.drafts[q.id] : undefined;
  const cursor = q ? (cursors[q.id] ?? 0) : 0;
  const rows = q ? q.options.length + 1 : 0; // the options, then "Other…"
  const setCursor = (c: number) => q && setCursors((m) => ({ ...m, [q.id]: (c + rows) % rows }));
  const setDraft = (d: Draft) => q && session.setDraft(q.id, d);
  const nextTab = () => setTab((t) => Math.min(t + 1, count));

  useInput(
    (input, key) => {
      if (key.leftArrow || (key.tab && key.shift)) return setTab((t) => Math.max(0, t - 1));
      if (key.rightArrow || key.tab) return setTab((t) => Math.min(count, t + 1));
      if (onReview) {
        if (key.upArrow || key.downArrow) return setReviewChoice((c) => 1 - c);
        if (key.return && !busy && session.canSubmit()) void session.submit(reviewChoice === 1);
        return;
      }
      if (!q) return;
      const answer = draft?.kind === "answer" ? draft : { kind: "answer" as const, choices: [] as number[] };
      if (key.upArrow) return setCursor(cursor - 1);
      if (key.downArrow) return setCursor(cursor + 1);
      const onOther = cursor === q.options.length;
      if (input === " " && q.multiSelect) {
        if (onOther) return setMode("other");
        const choices = answer.choices.includes(cursor) ? answer.choices.filter((c) => c !== cursor) : [...answer.choices, cursor].sort();
        return setDraft({ ...answer, choices });
      }
      if (key.return) {
        if (onOther) return setMode("other");
        if (!q.multiSelect) setDraft({ kind: "answer", choices: [cursor] });
        return nextTab();
      }
      if (input === "s") return setMode("skip");
      if (input === "p") return setMode("pass");
      if (input === "c") return setMode("clarify");
      if (input === "m") return setMode("message");
      if (input === "a" && draft?.kind !== "answer") return setDraft({ kind: "answer", choices: [0] });
    },
    { isActive: mode === null },
  );

  const close = () => setMode(null);
  let box: React.ReactNode = null;
  if (q && mode === "other") {
    box = (
      <TextBox
        label={`Other answer for Q${q.id}`}
        multiline
        initial={draft?.kind === "answer" ? (draft.other ?? "") : ""}
        allowEmpty
        onCancel={close}
        onDone={(text) => {
          const prev = draft?.kind === "answer" ? draft.choices : [];
          // Single choice: Other replaces the option; several: Other comes with them.
          setDraft({ kind: "answer", choices: q.multiSelect ? prev : text.trim() ? [] : [0], ...(text.trim() ? { other: text } : {}) });
          close();
          if (!q.multiSelect && text.trim()) nextTab();
        }}
      />
    );
  } else if (q && mode === "skip") {
    box = (
      <TextBox
        label={`Skip Q${q.id}: it comes back to you later. Why? (e.g. "need to check the code")`}
        max={500}
        onCancel={close}
        onDone={(reason) => {
          setDraft({ kind: "skip", reason });
          close();
          nextTab();
        }}
      />
    );
  } else if (q && mode === "pass") {
    box = (
      <TextBox
        label={`Ask someone else about Q${q.id}. Why? (optional, helps the next person)`}
        max={500}
        allowEmpty
        onCancel={close}
        onDone={(reason) => {
          setDraft({ kind: "pass", ...(reason.trim() ? { reason } : {}) });
          close();
          nextTab();
        }}
      />
    );
  } else if (q && mode === "clarify") {
    box = (
      <TextBox
        label={`Question about Q${q.id}, to the lead (the timer waits for the reply)`}
        multiline
        onCancel={close}
        onDone={(text) => {
          void session.clarify(q.id, text);
          close();
        }}
      />
    );
  } else if (mode === "message") {
    box = (
      <TextBox
        label="Message to the lead (a separate question, or anything worth mentioning)"
        multiline
        onCancel={close}
        onDone={(text) => {
          void session.messageLead(text, q?.id);
          close();
        }}
      />
    );
  }

  return (
    <Box flexDirection="column">
      <Tabs batch={batch} tab={tab} />
      {q ? <Question q={q} draft={draft} cursor={cursor} /> : <Review batch={batch} choice={reviewChoice} canSubmit={session.canSubmit()} busy={busy} />}
      {box}
      {mode === null && (
        <Text dimColor>
          {onReview
            ? "←/→ questions · ↑/↓ choose · Enter: submit"
            : `←/→ tabs · ↑/↓ move · ${q?.multiSelect ? "Space: tick · " : ""}Enter: ${q?.multiSelect ? "next" : "choose"} · s skip · p ask someone else · c question about this · m message the lead${draft?.kind !== "answer" ? " · a answer instead" : ""}`}
        </Text>
      )}
    </Box>
  );
}

function Tabs({ batch, tab }: { batch: BatchState; tab: number }) {
  return (
    <Box gap={1} marginBottom={1}>
      {batch.questions.map((q, i) => {
        const done = draftComplete(q, batch.drafts[q.id]);
        return (
          <Text key={q.id} inverse={tab === i} color={done ? "green" : "yellow"}>
            {` Q${q.id} ${done ? "✓" : "…"} `}
          </Text>
        );
      })}
      <Text inverse={tab >= batch.questions.length} bold>
        {" Review "}
      </Text>
    </Box>
  );
}

function Question({ q, draft, cursor }: { q: QuestionView; draft: Draft | undefined; cursor: number }) {
  const chosen = draft?.kind === "answer" ? draft.choices : [];
  return (
    <Box flexDirection="column">
      <Text dimColor>{q.topic}</Text>
      <Text bold wrap="wrap">{q.text}</Text>
      {q.context && (
        <Box flexDirection="column" borderStyle="single" borderColor="gray" paddingX={1} marginY={1}>
          {q.context.note && <Text color="yellow">{q.context.note}</Text>}
          {q.context.related.map((a) => (
            <Text key={a.answerId} wrap="wrap">
              <Text dimColor>Earlier: </Text>
              {a.question} <Text dimColor>→</Text> {a.answer} <Text dimColor>({a.by})</Text>
            </Text>
          ))}
        </Box>
      )}
      <Box flexDirection="column" marginTop={1}>
        {q.options.map((o, i) => {
          const mark = q.multiSelect ? (chosen.includes(i) ? "[x]" : "[ ]") : chosen.includes(i) ? "(•)" : "( )";
          return (
            <Box key={i} flexDirection="column">
              <Text color={cursor === i ? "cyan" : undefined}>
                {cursor === i ? "› " : "  "}
                {mark} {o.label}
                {i === 0 ? <Text color="green"> (Recommended)</Text> : null}
              </Text>
              {o.description && <Text dimColor>{"       "}{o.description}</Text>}
            </Box>
          );
        })}
        <Text color={cursor === q.options.length ? "cyan" : undefined}>
          {cursor === q.options.length ? "› " : "  "}
          {draft?.kind === "answer" && draft.other ? (q.multiSelect ? "[x]" : "(•)") : q.multiSelect ? "[ ]" : "( )"} Other…
          {draft?.kind === "answer" && draft.other ? <Text dimColor> {draft.other.replace(/\n/g, " / ")}</Text> : null}
        </Text>
      </Box>
      {draft && draft.kind !== "answer" && (
        <Text color="yellow">{draft.kind === "skip" ? `Skipped: ${draft.reason}` : `Asking someone else${draft.reason ? `: ${draft.reason}` : ""}`}</Text>
      )}
      {q.clarifications.map((c) => (
        <Box key={c.id} flexDirection="column" marginTop={1}>
          <Text wrap="wrap">
            <Text dimColor>You asked: </Text>
            {c.text}
          </Text>
          <Text wrap="wrap" color={c.reply ? "magenta" : "gray"}>
            {c.reply ? `Lead: ${c.reply}` : "Waiting for the lead…"}
          </Text>
        </Box>
      ))}
    </Box>
  );
}

function Review({ batch, choice, canSubmit, busy }: { batch: BatchState; choice: number; canSubmit: boolean; busy: boolean }) {
  return (
    <Box flexDirection="column">
      <Text bold>Review</Text>
      {batch.questions.map((q) => (
        <Text key={q.id} wrap="truncate-end">
          <Text color={draftComplete(q, batch.drafts[q.id]) ? "green" : "yellow"}>Q{q.id}</Text> {q.text} <Text dimColor>→</Text> {describeDraft(q, batch.drafts[q.id])}
        </Text>
      ))}
      <Box flexDirection="column" marginTop={1}>
        {["Submit", "Submit and get next batch"].map((label, i) => (
          <Text key={label} color={!canSubmit ? "gray" : choice === i ? "cyan" : undefined}>
            {choice === i ? "› " : "  "}
            {label}
          </Text>
        ))}
        {!canSubmit && <Text color="yellow">Every question needs an answer, a skip with a reason, or "ask someone else".</Text>}
        {busy && <Text dimColor>Sending…</Text>}
      </Box>
    </Box>
  );
}
