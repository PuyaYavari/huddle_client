// Questions (client 0004 decisions 1, 13, 14): one question per step with a step bar, options
// with the recommended one first but nothing chosen; choosing an option moves on (Back goes
// back); Other, Skip / Pass / Ask the lead; Review opens once every question is handled, with
// the two submit buttons; "Stop here" sends what's answered and gives the rest back. Also the
// idle view (waiting count, Get next question batch) and collisions.
import { useEffect, useState } from "react";
import type { AnswerView, QuestionView } from "@huddle/protocol";
import { describeDraft, draftComplete, type Draft } from "../../../core/drafts";
import type { CollisionMsg, SessionState } from "../../../core/session";
import { api } from "../api";
import { agentText, featureLabel } from "./Agents";

export function Questions({ s }: { s: SessionState }) {
  return (
    <div className="stack">
      {s.collisions.map((c) => (
        <Collision key={c.collisionId} c={c} />
      ))}
      {/* A new batch starts fresh at its first question, even right after the previous one. */}
      {s.batch ? <Batch key={s.batch.batchId} s={s} /> : <Idle s={s} />}
      <Notices s={s} />
    </div>
  );
}

function Idle({ s }: { s: SessionState }) {
  const connected = s.connection === "connected";
  const builder = s.status?.agents?.find((a) => a.agent === "builder");
  // While the builder works and nothing waits for this person, say so instead of offering an empty batch (client 0008 decision 8).
  if (builder && !s.waiting.count)
    return (
      <div className="card empty">
        <h2>Building{builder.feature ? ` ${featureLabel(builder.feature)}` : ""}</h2>
        <p className="muted">{agentText(builder, Date.now())}</p>
        <p className="muted small">New questions show up here when the agents have some for you.</p>
      </div>
    );
  return (
    <div className="card empty">
      <h2>{s.waiting.count ? `${s.waiting.count} question${s.waiting.count > 1 ? "s" : ""} waiting for you` : "No questions waiting"}</h2>
      {s.waiting.count > 0 && <p className="muted">from {s.waiting.topics} topic{s.waiting.topics === 1 ? "" : "s"}</p>}
      <p style={{ marginTop: 14 }}>
        <button className="primary" disabled={!connected || s.busy} onClick={() => void api().requestBatch()}>
          Get next question batch
        </button>
      </p>
    </div>
  );
}

function Batch({ s }: { s: SessionState }) {
  const b = s.batch!;
  const [step, setStep] = useState(0);
  const [stopping, setStopping] = useState(false);
  const done = (i: number) => draftComplete(b.questions[i]!, b.drafts[b.questions[i]!.id]);
  const allDone = b.questions.every((_, i) => done(i));
  // The Review tab opens once everything is handled; the last answer also leads there.
  const review = step >= b.questions.length;
  useEffect(() => {
    if (step > b.questions.length) setStep(b.questions.length);
  }, [b.questions.length, step]);
  /** After question i: the next one not handled yet (after i, then from the start), else the review. */
  const after = (i: number) => {
    const isDone = (k: number) => k === i || done(k);
    const order = [...b.questions.keys()].filter((k) => k > i).concat([...b.questions.keys()].filter((k) => k < i));
    const next = order.find((k) => !isDone(k));
    setStep(next ?? b.questions.length);
  };
  const answered = b.questions.filter((_, i) => done(i)).length;
  const q = b.questions[step];
  return (
    <div className="card">
      <div className="spread">
        <div className="steps" role="tablist">
          {b.questions.map((x, i) => (
            <button key={x.id} role="tab" aria-selected={i === step} className={`step ${i === step ? "current" : ""} ${done(i) ? "done" : ""}`} onClick={() => setStep(i)}>
              Q{i + 1}
            </button>
          ))}
          <button role="tab" aria-selected={review} className={`step ${review ? "current" : ""}`} disabled={!allDone} title={allDone ? undefined : "Answer every question first"} onClick={() => setStep(b.questions.length)}>
            Review
          </button>
        </div>
        {!stopping && (
          <button className="link" onClick={() => setStopping(true)}>
            Stop here…
          </button>
        )}
      </div>
      {stopping && (
        <div className="banner info">
          <div className="grow">
            {answered === b.questions.length
              ? "Send your answers and stop?"
              : `Send the ${answered} you've handled and give the other ${b.questions.length - answered} back, for later or for someone else?`}
          </div>
          <button className="primary" disabled={s.busy} onClick={() => void api().stopBatch()}>
            Stop and send
          </button>
          <button onClick={() => setStopping(false)}>Cancel</button>
        </div>
      )}
      {review || !q ? (
        <Review s={s} allDone={allDone} goTo={setStep} />
      ) : (
        // Remounts (and takes the host's draft again) only when the question itself changes, e.g. new options from the lead.
        <QuestionStep key={`${q.id}:${JSON.stringify(q.options)}`} q={q} draft={b.drafts[q.id]} busy={s.busy} next={() => after(step)} back={step > 0 ? () => setStep(step - 1) : undefined} />
      )}
    </div>
  );
}

function QuestionStep({ q, draft, busy, next, back }: { q: QuestionView; draft: Draft | undefined; busy: boolean; next: () => void; back?: () => void }) {
  // The step keeps its own draft while you edit: changes go to the app at once, but the app's
  // snapshots arrive later, so building on them would lose quick changes (e.g. a tick, then typing).
  const [d, setLocal] = useState<Draft>(draft ?? { kind: "answer", choices: [] });
  const [asking, setAsking] = useState(false);
  const [askText, setAskText] = useState("");
  const set = (nd: Draft) => {
    setLocal(nd);
    void api().setDraft(q.id, nd);
  };
  const choices = d.kind === "answer" ? d.choices : [];
  const other = d.kind === "answer" ? (d.other ?? "") : "";
  const [otherChosen, setOtherChosen] = useState(!q.multiSelect && d.kind === "answer" && d.choices.length === 0 && !!d.other);
  const toggle = (i: number) => {
    if (q.multiSelect) set({ kind: "answer", choices: choices.includes(i) ? choices.filter((c) => c !== i) : [...choices, i].sort((a, b) => a - b), ...(other ? { other } : {}) });
    else {
      // One click answers a single-choice question and moves on (decision 13).
      setOtherChosen(false);
      set({ kind: "answer", choices: [i] });
      next();
    }
  };
  return (
    <div>
      <div className="topic">{q.topic}</div>
      <div className="question-text">{q.text}</div>
      {q.context && (q.context.note || q.context.related.length > 0) && (
        <div className="context">
          {q.context.note && <p>{q.context.note}</p>}
          {q.context.related.map((r) => (
            <Related key={r.answerId} r={r} />
          ))}
        </div>
      )}
      {d.kind === "answer" && (
        <div role={q.multiSelect ? "group" : "radiogroup"}>
          {q.options.map((o, i) => (
            <label key={i} className={`option ${choices.includes(i) ? "selected" : ""}`}>
              <input type={q.multiSelect ? "checkbox" : "radio"} name={`q${q.id}`} checked={choices.includes(i)} onChange={() => toggle(i)} />
              <span>
                <b>{i === 0 ? o.label.replace(/\s*\(recommended\)\s*$/i, "") : o.label}</b>
                {i === 0 && <span className="recommended">Recommended</span>}
                {o.description && <div className="muted small">{o.description}</div>}
              </span>
            </label>
          ))}
          <label className={`option ${(q.multiSelect ? other : otherChosen) ? "selected" : ""}`}>
            <input
              type={q.multiSelect ? "checkbox" : "radio"}
              name={`q${q.id}`}
              checked={q.multiSelect ? other.length > 0 : otherChosen}
              onChange={() => {
                if (q.multiSelect) set({ kind: "answer", choices }); /* unticking Other clears its text */
                else {
                  setOtherChosen(true);
                  set({ kind: "answer", choices: [], ...(other ? { other } : {}) });
                }
              }}
            />
            <span style={{ flex: 1 }}>
              <b>Other</b>
              <textarea
                placeholder="Your own answer"
                value={other}
                maxLength={4000}
                onFocus={() => !q.multiSelect && setOtherChosen(true)}
                onChange={(e) => {
                  if (!q.multiSelect) setOtherChosen(true);
                  set({ kind: "answer", choices: q.multiSelect ? choices : [], ...(e.target.value ? { other: e.target.value } : {}) });
                }}
              />
            </span>
          </label>
        </div>
      )}
      {d.kind === "skip" && (
        <div className="card">
          <b>Skip for now</b> <span className="muted">(it comes back to you later)</span>
          <input type="text" placeholder="Why? e.g. need to check X first" value={d.reason} onChange={(e) => set({ kind: "skip", reason: e.target.value })} />
          <button className="link" onClick={() => set({ kind: "answer", choices: [] })}>
            Answer it instead
          </button>
        </div>
      )}
      {d.kind === "pass" && (
        <div className="card">
          <b>Ask someone else</b>
          <input type="text" placeholder="Why? (optional)" value={d.reason ?? ""} onChange={(e) => set({ kind: "pass", ...(e.target.value ? { reason: e.target.value } : {}) })} />
          <button className="link" onClick={() => set({ kind: "answer", choices: [] })}>
            Answer it instead
          </button>
        </div>
      )}
      {q.clarifications.length > 0 && (
        <div className="context">
          {q.clarifications.map((c) => (
            <p key={c.id}>
              <b>You asked:</b> {c.text}
              <br />
              <b>Lead:</b> {c.reply ?? <span className="muted">waiting for the reply… (the hand-on timer waits too)</span>}
            </p>
          ))}
        </div>
      )}
      {asking && (
        <div className="stack" style={{ marginTop: 10 }}>
          <textarea autoFocus placeholder="Your question about this, for the lead" value={askText} onChange={(e) => setAskText(e.target.value)} />
          <div className="row">
            <button
              className="primary"
              disabled={!askText.trim() || busy}
              onClick={() => {
                void api().clarify(q.id, askText.trim());
                setAskText("");
                setAsking(false);
              }}
            >
              Send to the lead
            </button>
            <button onClick={() => setAsking(false)}>Cancel</button>
          </div>
        </div>
      )}
      <div className="spread" style={{ marginTop: 14 }}>
        <div className="row">
          {d.kind === "answer" && <button onClick={() => set({ kind: "skip", reason: "" })}>Skip</button>}
          {d.kind === "answer" && <button onClick={() => set({ kind: "pass" })}>Ask someone else</button>}
          {!asking && <button onClick={() => setAsking(true)}>Ask the lead about this</button>}
        </div>
        <div className="row">
          {back && <button onClick={back}>Back</button>}
          <button className="primary" disabled={!draftComplete(q, d)} onClick={next}>
            Next
          </button>
        </div>
      </div>
    </div>
  );
}

function Review({ s, allDone, goTo }: { s: SessionState; allDone: boolean; goTo: (i: number) => void }) {
  const b = s.batch!;
  return (
    <div>
      <h2>Review your answers</h2>
      {b.questions.map((q, i) => (
        <div key={q.id} className="review-row spread">
          <div>
            <div className="muted small">
              Q{i + 1} · {q.topic}
            </div>
            <div>{q.text}</div>
            <div style={{ marginTop: 4 }}>
              <b>{describeDraft(q, b.drafts[q.id])}</b>
            </div>
          </div>
          <button className="link" onClick={() => goTo(i)}>
            Change
          </button>
        </div>
      ))}
      {!allDone && <p className="muted">Every question needs an answer, a skip reason, or "ask someone else".</p>}
      <div className="row" style={{ marginTop: 14, justifyContent: "flex-end" }}>
        <button disabled={!allDone || s.busy} onClick={() => void api().submit(false)}>
          Submit
        </button>
        <button className="primary" disabled={!allDone || s.busy} onClick={() => void api().submit(true)}>
          Submit and get next batch
        </button>
      </div>
    </div>
  );
}

function Related({ r }: { r: AnswerView }) {
  return (
    <p className="small">
      <b>{r.by}</b> answered "{r.question}": {r.answer}
    </p>
  );
}

function Collision({ c }: { c: CollisionMsg }) {
  const [text, setText] = useState("");
  if (c.role === "owner")
    return (
      <div className="card">
        <h2>Settle a collision</h2>
        <p>{c.note}</p>
        {[c.a, c.b].map((x) => (
          <div key={x.answerId} className="context spread">
            <span>
              <b>{x.by}</b> on "{x.question}": {x.answer}
            </span>
            <button onClick={() => void api().collisionDecide(c.collisionId, { answerId: x.answerId })}>Take this</button>
          </div>
        ))}
        <textarea placeholder="Or decide with your own text" value={text} onChange={(e) => setText(e.target.value)} />
        <button disabled={!text.trim()} onClick={() => void api().collisionDecide(c.collisionId, { text: text.trim() })}>
          Decide with this text
        </button>
      </div>
    );
  return (
    <div className="card">
      <h2>Your answer collides with another one</h2>
      <p>{c.note}</p>
      <div className="context">
        <p>
          <b>You</b> on "{c.a.question}": {c.a.answer}
        </p>
        <p>
          <b>{c.b.by}</b> on "{c.b.question}": {c.b.answer}
        </p>
      </div>
      <div className="row">
        <button onClick={() => void api().collisionChoice(c.collisionId, "mine")}>Keep mine</button>
        <button onClick={() => void api().collisionChoice(c.collisionId, "theirs")}>Take theirs</button>
        <button onClick={() => void api().collisionChoice(c.collisionId, "owner")}>Leave it to the owner</button>
      </div>
    </div>
  );
}

function Notices({ s }: { s: SessionState }) {
  if (!s.notices.length) return null;
  return (
    <div>
      <h3>Recent</h3>
      {[...s.notices].reverse().map((n, i) => (
        <div key={i} className={`notice ${n.kind}`}>
          <span className="muted small">{n.at}</span> {n.text}
        </div>
      ))}
    </div>
  );
}
