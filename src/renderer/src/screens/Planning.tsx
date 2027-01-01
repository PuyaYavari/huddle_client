// Planning (client 0005 decisions 1, 3-5, 7, 8; product 0003 decisions 5-9): on the left a short
// list (the general topics, History, and the plan order by name, features of one group under
// its label; the owner drags to reorder); on the right the one selected thing: a feature's
// details above its conversation, a general topic, History or a new topic.
import { useEffect, useRef, useState } from "react";
import type { FeatureView, HostMessage } from "@huddle/protocol";
import type { SessionState, TopicFull } from "../../../core/session";
import { api } from "../api";
import { Diff } from "./Diff";
import { Markdown } from "./Markdown";

type Proposal = TopicFull["proposals"][number];

type Selected =
  | { kind: "feature"; key: string }
  | { kind: "topic"; id: number }
  | { kind: "history" }
  | { kind: "new" }
  | null;

function planItems(s: SessionState): FeatureView[] {
  const o = s.overview;
  if (!o) return [];
  const byKey = new Map(o.features.map((f) => [f.key, f]));
  return o.order.map((k) => byKey.get(k)).filter((f): f is FeatureView => !!f);
}

function move(items: FeatureView[], from: number, to: number) {
  if (to < 0 || to >= items.length || from === to) return;
  const keys = items.map((f) => f.key);
  const [k] = keys.splice(from, 1);
  keys.splice(to, 0, k!);
  void api().reorderPlan(keys);
}

/** The plan, by name only: each feature is its own small container, with its group's name inside
 *  it, so containers move as a whole. The owner drags one by its grip; a line shows where it lands. */
function OrderList({
  s,
  isOwner,
  selected,
  onSelect,
  unreadOf,
  phone = false,
}: {
  s: SessionState;
  isOwner: boolean;
  selected: string | null;
  onSelect: (key: string) => void;
  unreadOf: (key: string) => number;
  /** Touch has no drag and drop: ▲ ▼ buttons instead of the grip. */
  phone?: boolean;
}) {
  const [drag, setDrag] = useState<number | null>(null);
  const [drop, setDrop] = useState<number | null>(null); // the gap the feature would land in: 0 = before the first
  const items = planItems(s);
  if (!s.overview) return <p className="muted small">No plan yet.</p>;
  if (!items.length) return <p className="muted small">No plan order yet.</p>;
  const end = () => {
    setDrag(null);
    setDrop(null);
  };
  const land = () => {
    if (drag !== null && drop !== null)
      move(items, drag, drop > drag ? drop - 1 : drop);
    end();
  };
  // A gap next to the dragged feature changes nothing, so it shows no line.
  const shows = (gap: number) =>
    drag !== null && drop === gap && gap !== drag && gap !== drag + 1;
  return (
    <ol
      className={`order ${s.highlight.includes("order") ? "highlight" : ""} ${drag !== null ? "dragging-list" : ""}`}
      aria-label="Plan order"
    >
      {items.map((f, i) => {
        const unread = unreadOf(f.key);
        return (
          <li
            key={f.key}
            draggable={isOwner && !phone}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", f.key);
              setDrag(i);
            }}
            onDragOver={(e) => {
              if (!isOwner || drag === null) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              const r = e.currentTarget.getBoundingClientRect();
              setDrop(e.clientY < r.top + r.height / 2 ? i : i + 1);
            }}
            onDrop={(e) => {
              e.preventDefault();
              land();
            }}
            onDragEnd={end}
            className={[
              drag === i ? "dragging" : "",
              shows(i) ? "drop-before" : "",
              shows(i + 1) && i === items.length - 1 ? "drop-after" : "",
              s.highlight.includes(f.key) ? "highlight" : "",
              selected === f.key ? "selected" : "",
            ].join(" ")}
          >
            <button
              className="item"
              aria-current={selected === f.key ? "true" : undefined}
              title={f.group ? `${f.name} (${f.group})` : f.name}
              onClick={() => onSelect(f.key)}
            >
              {isOwner && !phone && (
                <span className="grip" aria-hidden title="Drag to reorder">
                  ⠿
                </span>
              )}
              <span className="grow name">
                {f.group && <span className="item-group">{f.group}</span>}
                <span className="item-name">{f.name}</span>
              </span>
              {f.level === "plan" && <span className="muted small">plan</span>}
              {unread ? <span className="badge">{unread}</span> : null}
            </button>
            {isOwner && phone && (
              <span className="move">
                <button
                  aria-label={`Move ${f.name} up`}
                  disabled={i === 0}
                  onClick={() => move(items, i, i - 1)}
                >
                  ▲
                </button>
                <button
                  aria-label={`Move ${f.name} down`}
                  disabled={i === items.length - 1}
                  onClick={() => move(items, i, i + 1)}
                >
                  ▼
                </button>
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** The selected feature's details, above its conversation. */
function FeatureHeader({
  s,
  f,
  isOwner,
}: {
  s: SessionState;
  f: FeatureView;
  isOwner: boolean;
}) {
  const items = planItems(s);
  const i = items.findIndex((x) => x.key === f.key);
  const done = f.milestones.filter((m) => m.done).length;
  const total = f.milestones.length;
  return (
    <div
      className={`card plan-feature stack ${s.highlight.includes(f.key) ? "highlight" : ""}`}
    >
      <div className="spread">
        <div>
          <h2>{f.name}</h2>
          <div className="muted small">
            {f.group && <span className="pill">{f.group}</span>} {f.key} ·{" "}
            {f.level === "plan" ? "not started (plan)" : f.status}
            {f.questions.total
              ? ` · questions ${f.questions.unanswered}/${f.questions.total} unanswered`
              : ""}
          </div>
        </div>
        {isOwner && i >= 0 && (
          <span className="row nowrap">
            <button
              className="icon"
              aria-label={`Move ${f.name} up`}
              disabled={i === 0}
              onClick={() => move(items, i, i - 1)}
            >
              ↑
            </button>
            <button
              className="icon"
              aria-label={`Move ${f.name} down`}
              disabled={i === items.length - 1}
              onClick={() => move(items, i, i + 1)}
            >
              ↓
            </button>
          </span>
        )}
      </div>
      {total > 0 && (
        <div className="row nowrap">
          <div
            className="bar wide"
            role="progressbar"
            aria-label={`${f.name} progress`}
            aria-valuenow={done}
            aria-valuemax={total}
          >
            <span style={{ width: `${(done / total) * 100}%` }} />
          </div>
          <span className="muted small">
            {done}/{total}
          </span>
        </div>
      )}
      {f.description && (
        <div className="description">
          <Markdown text={f.description} />
        </div>
      )}
    </div>
  );
}

function ProposalCard({ p }: { p: Proposal }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const pill = {
    open: "",
    applying: "warn",
    applied: "ok",
    rejected: "bad",
    superseded: "bad",
  }[p.state];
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
            <textarea
              placeholder="Why not? (optional; the lead sees it)"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="row">
              <button
                className="danger"
                onClick={() =>
                  void api().rejectProposal(p.id, reason.trim() || undefined)
                }
              >
                Reject
              </button>
              <button onClick={() => setRejecting(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div className="row">
            <button
              className="primary"
              onClick={() => void api().applyProposal(p.id)}
            >
              Apply
            </button>
            <button onClick={() => setRejecting(true)}>Reject…</button>
          </div>
        ))}
      {p.state === "applying" && (
        <p className="muted">The lead is making the change in the docs…</p>
      )}
      {p.reason && (
        <p className="small">
          <b>{p.state === "rejected" ? "Your reason:" : "The lead:"}</b>{" "}
          {p.reason}
        </p>
      )}
      {p.state === "applied" && (
        <>
          <p className="small muted">
            Applied in{" "}
            {p.commits
              .map((c) => c.replace(/@([0-9a-f]{7})[0-9a-f]*/, "@$1"))
              .join(", ") || "the docs"}
          </p>
          {p.diff && <Diff diff={p.diff} />}
        </>
      )}
    </div>
  );
}

function Conversation({
  open,
  leadWorking,
}: {
  open: TopicFull;
  leadWorking: boolean;
}) {
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const items = [
    ...open.messages.map((m) => ({ at: m.at, kind: "m" as const, m })),
    ...open.proposals.map((p) => ({ at: p.createdAt, kind: "p" as const, p })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const last = open.messages.at(-1);
  // Scrolls only the discussion, never the page. (Braces matter in effects: newer Chromium returns a
  // Promise from scrollIntoView, which React would take for a cleanup.)
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [items.length, open.topic.id]);
  return (
    <div className="conversation">
      {open.topic.why && (
        <p className="muted small">
          The lead started this topic: {open.topic.why}
        </p>
      )}
      <div className="messages" ref={list}>
        {items.length === 0 && (
          <p className="muted">Nothing yet. Write to the lead below.</p>
        )}
        {items.map((it) =>
          it.kind === "m" ? (
            <div key={`m${it.m.id}`} className={`msg ${it.m.from}`}>
              <div className="small muted">
                {it.m.from === "lead" ? "Lead" : "You"} ·{" "}
                {new Date(it.m.at).toLocaleString()}
              </div>
              {it.m.from === "lead" ? (
                <Markdown text={it.m.text} />
              ) : (
                <div style={{ whiteSpace: "pre-wrap" }}>{it.m.text}</div>
              )}
            </div>
          ) : (
            <ProposalCard key={`p${it.p.id}`} p={it.p} />
          ),
        )}
        {last?.from === "owner" && (
          <p className="muted small waiting">
            {leadWorking
              ? "The lead is working on something else; it answers this next."
              : "Waiting for the lead…"}
          </p>
        )}
      </div>
      <div className="compose">
        <textarea
          placeholder="Write to the lead…"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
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
  const [items, setItems] = useState<
    Extract<HostMessage, { type: "history" }>["items"] | null
  >(null);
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
  if (!items.length)
    return (
      <p className="muted">
        No changes to the plan yet. Every commit touching the plan's documents
        shows here, with its diff.
      </p>
    );
  return (
    <div className="stack">
      {items.map((h) => (
        <div key={h.id} className="card">
          <div className="spread">
            <b>{h.why}</b>
            <span className="muted small">
              {new Date(h.at).toLocaleString()}
            </span>
          </div>
          <p className="muted small">
            {h.commit.replace(/@([0-9a-f]{7})[0-9a-f]*/, "@$1")}
            {h.proposalId ? ` · proposal ${h.proposalId}` : ""} ·{" "}
            {h.files.join(", ")}
          </p>
          <Diff diff={h.diff} />
        </div>
      ))}
    </div>
  );
}

export function Planning({
  s,
  phone = false,
  startInDetail = false,
}: {
  s: SessionState;
  phone?: boolean;
  startInDetail?: boolean;
}) {
  const isOwner = s.me?.role === "owner";
  const p = s.planning;
  const [pick, setPick] = useState<Selected>(null);
  // On a phone one pane shows at a time: the topics and the plan, or the one thing opened from them.
  const [pane, setPane] = useState<"list" | "detail">(
    startInDetail ? "detail" : "list",
  );
  const showList = !phone || pane === "list";
  const showDetail = !phone || pane === "detail";
  const [subject, setSubject] = useState("");

  useEffect(() => {
    void api().planningVisible(true);
    return () => void api().planningVisible(false);
  }, []);

  // Open "Feature order" when nothing is open yet.
  const first =
    p.topics.find((t) => t.subject === "Feature order") ?? p.topics[0];
  useEffect(() => {
    if (isOwner && !p.open && first) void api().openTopic(first.id);
  }, [isOwner, p.open, first?.id]);

  // One thing is open at a time. For the owner an open topic decides it (also when Progress opened a feature's topic).
  const sel: Selected =
    pick?.kind === "history" || pick?.kind === "new" || !isOwner
      ? pick
      : p.open
        ? p.open.topic.feature
          ? { kind: "feature", key: p.open.topic.feature }
          : { kind: "topic", id: p.open.topic.id }
        : pick;
  const selectFeature = (key: string) => {
    setPick({ kind: "feature", key });
    setPane("detail");
    if (isOwner) void api().startTopic({ feature: key });
  };
  const selectTopic = (id: number) => {
    setPick({ kind: "topic", id });
    setPane("detail");
    void api().openTopic(id);
  };
  const unreadOf = (key: string) => {
    const t = p.topics.find((x) => x.feature === key);
    return t ? (p.unread[t.id] ?? 0) : 0;
  };
  const feature =
    sel?.kind === "feature"
      ? s.overview?.features.find((f) => f.key === sel.key)
      : undefined;
  const general = p.topics.filter((t) => !t.feature);

  return (
    <div className={`planning ${phone ? `on-phone pane-${pane}` : ""}`}>
      {showList && (
        <div className="plan-left">
          {isOwner && (
            <div className="card topics-card">
              <h2>Topics</h2>
              <ul className="order topics" aria-label="Topics">
                {general.map((t) => (
                  <li
                    key={t.id}
                    className={
                      sel?.kind === "topic" && sel.id === t.id ? "selected" : ""
                    }
                  >
                    <button
                      className="item"
                      aria-current={
                        sel?.kind === "topic" && sel.id === t.id
                          ? "true"
                          : undefined
                      }
                      onClick={() => selectTopic(t.id)}
                    >
                      <span className="grow">{t.subject}</span>
                      {t.startedBy === "lead" && (
                        <span className="muted small">lead</span>
                      )}
                      {p.unread[t.id] ? (
                        <span className="badge">{p.unread[t.id]}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
                <li className={sel?.kind === "history" ? "selected" : ""}>
                  <button
                    className="item"
                    onClick={() => {
                      setPick({ kind: "history" });
                      setPane("detail");
                    }}
                  >
                    <span className="grow">History</span>
                  </button>
                </li>
                <li className={sel?.kind === "new" ? "selected" : ""}>
                  <button
                    className="item"
                    onClick={() => {
                      setPick({ kind: "new" });
                      setPane("detail");
                    }}
                  >
                    <span className="grow">+ New topic</span>
                  </button>
                </li>
              </ul>
            </div>
          )}
          <div className="card plan-card">
            <h2>Plan order</h2>
            <p className="muted small">
              {isOwner
                ? phone
                  ? "Tap a feature to discuss it; ▲ ▼ move it."
                  : "Drag a feature by its ⠿ grip to reorder; click it to discuss it."
                : phone
                  ? "Tap a feature to see it. The owner discusses the plan with the lead."
                  : "Click a feature to see it. The owner discusses the plan with the lead."}
            </p>
            <div className="plan-scroll">
              <OrderList
                s={s}
                isOwner={isOwner}
                selected={feature?.key ?? null}
                onSelect={selectFeature}
                unreadOf={unreadOf}
                phone={phone}
              />
            </div>
          </div>
        </div>
      )}
      {showDetail && (
        <div className="topic-pane">
          {phone && (
            <button className="link back" onClick={() => setPane("list")}>
              ‹ Topics and plan
            </button>
          )}
          {sel?.kind === "new" && (
            <div className="card stack">
              <h2>New topic</h2>
              <input
                type="text"
                placeholder="Subject, e.g. Release in spring?"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
              />
              <div className="row">
                <button
                  className="primary"
                  disabled={!subject.trim()}
                  onClick={() => {
                    void api().startTopic({ subject: subject.trim() });
                    setSubject("");
                    setPick(null);
                  }}
                >
                  Start
                </button>
              </div>
            </div>
          )}
          {sel?.kind === "history" && (
            <>
              <h2>History</h2>
              <div className="pane-scroll">
                <HistoryView />
              </div>
            </>
          )}
          {sel?.kind === "feature" &&
            (feature ? (
              <>
                <FeatureHeader s={s} f={feature} isOwner={isOwner} />
                {isOwner &&
                  (p.open?.topic.feature === feature.key ? (
                    <Conversation open={p.open} leadWorking={p.leadWorking} />
                  ) : (
                    <p className="muted">Loading…</p>
                  ))}
              </>
            ) : (
              <p className="muted">
                This feature is no longer in the overview.
              </p>
            ))}
          {sel?.kind === "topic" &&
            (p.open && p.open.topic.id === sel.id ? (
              <>
                <h2>{p.open.topic.subject}</h2>
                <Conversation open={p.open} leadWorking={p.leadWorking} />
              </>
            ) : (
              <p className="muted">Loading…</p>
            ))}
          {!sel && (
            <p className="muted">
              {isOwner
                ? "Loading…"
                : "Pick a feature on the left to see what it is about."}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
