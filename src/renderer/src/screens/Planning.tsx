// Planning (client 0005 decisions 1, 3-5, 7; product 0003 decisions 5-9): the plan order on
// the left (the owner drags to reorder; developers see it read-only), the open topic on the
// right with the lead's replies as markdown and proposal cards to apply or reject, a History
// tab with the plan's changes as diffs, and new topics.
import { useEffect, useRef, useState } from "react";
import type { FeatureView, HostMessage } from "@huddle/protocol";
import type { SessionState, TopicFull } from "../../../core/session";
import { api } from "../api";
import { Diff } from "./Diff";
import { Markdown } from "./Markdown";

type Proposal = TopicFull["proposals"][number];

function OrderList({ s, isOwner }: { s: SessionState; isOwner: boolean }) {
  const o = s.overview;
  const [drag, setDrag] = useState<number | null>(null);
  if (!o) return <p className="muted">No plan yet.</p>;
  const byKey = new Map(o.features.map((f) => [f.key, f]));
  const items = o.order.map((k) => byKey.get(k)).filter((f): f is FeatureView => !!f);
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    const keys = items.map((f) => f.key);
    const [k] = keys.splice(from, 1);
    keys.splice(to, 0, k!);
    void api().reorderPlan(keys);
  };
  if (!items.length) return <p className="muted">No plan order yet.</p>;
  return (
    <ol className={`order ${s.highlight.includes("order") ? "highlight" : ""}`} aria-label="Plan order">
      {items.map((f, i) => (
        <li
          key={f.key}
          draggable={isOwner}
          onDragStart={() => setDrag(i)}
          onDragOver={(e) => isOwner && e.preventDefault()}
          onDrop={() => {
            if (drag !== null) move(drag, i);
            setDrag(null);
          }}
          className={`${drag === i ? "dragging" : ""} ${s.highlight.includes(f.key) ? "highlight" : ""}`}
        >
          {isOwner && <span className="grip" aria-hidden>⋮⋮</span>}
          <span className="grow">
            {isOwner ? (
              <button className="link" onClick={() => void api().startTopic({ feature: f.key })}>
                {f.name}
              </button>
            ) : (
              f.name
            )}
            <div className="muted small">
              {f.key}
              {f.level === "plan" ? " · plan" : ` · ${f.status}`}
            </div>
          </span>
          {isOwner && (
            <span className="row nowrap">
              <button className="icon" aria-label={`Move ${f.name} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
                ↑
              </button>
              <button className="icon" aria-label={`Move ${f.name} down`} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
                ↓
              </button>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function ProposalCard({ p }: { p: Proposal }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const pill = { open: "", applying: "warn", applied: "ok", rejected: "bad", superseded: "bad" }[p.state];
  return (
    <div className={`proposal card ${p.state}`}>
      <div className="spread">
        <h3>Proposal: {p.title}</h3>
        <span className={`pill ${pill}`}>{p.state}</span>
      </div>
      <p>{p.why}</p>
      <table className="md-table">
        <thead>
          <tr>
            <th>What</th>
            <th>Before</th>
            <th>After</th>
          </tr>
        </thead>
        <tbody>
          {p.changes.map((c, i) => (
            <tr key={i}>
              <td>{c.what}</td>
              <td className="del-text">{c.before}</td>
              <td className="add-text">{c.after}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {p.state === "open" &&
        (rejecting ? (
          <div className="stack">
            <textarea placeholder="Why not? (optional; the lead sees it)" value={reason} onChange={(e) => setReason(e.target.value)} />
            <div className="row">
              <button className="danger" onClick={() => void api().rejectProposal(p.id, reason.trim() || undefined)}>
                Reject
              </button>
              <button onClick={() => setRejecting(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="row">
            <button className="primary" onClick={() => void api().applyProposal(p.id)}>
              Apply
            </button>
            <button onClick={() => setRejecting(true)}>Reject…</button>
          </div>
        ))}
      {p.state === "applying" && <p className="muted">The lead is making the change in the docs…</p>}
      {p.reason && (
        <p className="small">
          <b>{p.state === "rejected" ? "Your reason:" : "The lead:"}</b> {p.reason}
        </p>
      )}
      {p.state === "applied" && (
        <>
          <p className="small muted">Applied in {p.commits.map((c) => c.replace(/@([0-9a-f]{7})[0-9a-f]*/, "@$1")).join(", ") || "the docs"}</p>
          {p.diff && <Diff diff={p.diff} />}
        </>
      )}
    </div>
  );
}

function Conversation({ open, leadWorking }: { open: TopicFull; leadWorking: boolean }) {
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const items = [...open.messages.map((m) => ({ at: m.at, kind: "m" as const, m })), ...open.proposals.map((p) => ({ at: p.createdAt, kind: "p" as const, p }))].sort((a, b) => a.at.localeCompare(b.at));
  const last = open.messages.at(-1);
  // Braces matter: newer Chromium returns a Promise from scrollIntoView, which React would take for a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [items.length]);
  return (
    <div className="conversation">
      {open.topic.why && (
        <p className="muted small">
          The lead started this topic: {open.topic.why}
        </p>
      )}
      <div className="messages">
        {items.length === 0 && <p className="muted">Nothing yet. Write to the lead below.</p>}
        {items.map((it) =>
          it.kind === "m" ? (
            <div key={`m${it.m.id}`} className={`msg ${it.m.from}`}>
              <div className="small muted">
                {it.m.from === "lead" ? "Lead" : "You"} · {new Date(it.m.at).toLocaleString()}
              </div>
              {it.m.from === "lead" ? <Markdown text={it.m.text} /> : <div style={{ whiteSpace: "pre-wrap" }}>{it.m.text}</div>}
            </div>
          ) : (
            <ProposalCard key={`p${it.p.id}`} p={it.p} />
          ),
        )}
        {last?.from === "owner" && <p className="muted small waiting">{leadWorking ? "The lead is working on something else; it answers this next." : "Waiting for the lead…"}</p>}
        <div ref={end} />
      </div>
      <div className="compose">
        <textarea placeholder="Write to the lead…" value={text} onChange={(e) => setText(e.target.value)} />
        <button
          className="primary"
          disabled={!text.trim()}
          onClick={() => {
            void api().sendTopic(text.trim());
            setText("");
          }}
        >
          Send
        </button>
      </div>
    </div>
  );
}

function HistoryView() {
  const [items, setItems] = useState<Extract<HostMessage, { type: "history" }>["items"] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void api()
      .ownerRequest({ type: "plan.history" })
      .then((r) => {
        if ("error" in r) setError(r.error);
        else if (r.type === "history") setItems(r.items);
        else if (r.type === "error") setError(r.message);
      });
  }, []);
  if (error) return <div className="error">{error}</div>;
  if (!items) return <p className="muted">Loading…</p>;
  if (!items.length) return <p className="muted">No changes to the plan yet. Every commit touching the plan's documents shows here, with its diff.</p>;
  return (
    <div className="stack">
      {items.map((h) => (
        <div key={h.id} className="card">
          <div className="spread">
            <b>{h.why}</b>
            <span className="muted small">{new Date(h.at).toLocaleString()}</span>
          </div>
          <p className="muted small">
            {h.commit.replace(/@([0-9a-f]{7})[0-9a-f]*/, "@$1")}
            {h.proposalId ? ` · proposal ${h.proposalId}` : ""} · {h.files.join(", ")}
          </p>
          <Diff diff={h.diff} />
        </div>
      ))}
    </div>
  );
}

export function Planning({ s }: { s: SessionState }) {
  const isOwner = s.me?.role === "owner";
  const p = s.planning;
  const [view, setView] = useState<"topic" | "history" | "new">("topic");
  const [subject, setSubject] = useState("");

  useEffect(() => {
    void api().planningVisible(true);
    return () => void api().planningVisible(false);
  }, []);

  // Open "Feature order" when nothing is open yet.
  const first = p.topics.find((t) => t.subject === "Feature order") ?? p.topics[0];
  useEffect(() => {
    if (isOwner && !p.open && first) void api().openTopic(first.id);
  }, [isOwner, p.open, first?.id]);

  if (!isOwner)
    return (
      <div className="stack">
        <h1>Planning</h1>
        <p className="muted">The plan's order. The owner discusses it with the lead; changes show here as they happen.</p>
        <div className="card">
          <OrderList s={s} isOwner={false} />
        </div>
      </div>
    );

  return (
    <div className="planning">
      <div className="card order-pane">
        <h2>Plan order</h2>
        <p className="muted small">Drag (or use ↑↓) to reorder; the lead writes it into the docs. Click a feature to discuss it.</p>
        <OrderList s={s} isOwner />
      </div>
      <div className="topic-pane">
        <div className="tabs wrap" role="tablist">
          {p.topics.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={view === "topic" && p.open?.topic.id === t.id}
              className={`tab ${view === "topic" && p.open?.topic.id === t.id ? "active" : ""}`}
              onClick={() => {
                setView("topic");
                void api().openTopic(t.id);
              }}
            >
              {t.subject}
              {p.unread[t.id] ? <span className="badge">{p.unread[t.id]}</span> : null}
            </button>
          ))}
          <button role="tab" aria-selected={view === "history"} className={`tab ${view === "history" ? "active" : ""}`} onClick={() => setView("history")}>
            History
          </button>
          <button className="tab" onClick={() => setView("new")}>
            + New topic
          </button>
        </div>
        {view === "new" && (
          <div className="card stack">
            <h2>New topic</h2>
            <input type="text" placeholder="Subject, e.g. Release in spring?" value={subject} onChange={(e) => setSubject(e.target.value)} />
            <div className="row">
              <button
                className="primary"
                disabled={!subject.trim()}
                onClick={() => {
                  void api().startTopic({ subject: subject.trim() });
                  setSubject("");
                  setView("topic");
                }}
              >
                Start
              </button>
            </div>
          </div>
        )}
        {view === "history" && <HistoryView />}
        {view === "topic" && (p.open ? <Conversation open={p.open} leadWorking={p.leadWorking} /> : <p className="muted">Loading…</p>)}
      </div>
    </div>
  );
}
