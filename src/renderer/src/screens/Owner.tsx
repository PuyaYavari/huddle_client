// Owner (client 0004 decision 6): approvals of outward steps, open questions (who has them, how
// long, hand on), the activity log and the build jobs. Invites and people are the hub's now
// (client 0006: the hub owner's Hub section).
import { useCallback, useEffect, useState } from "react";
import type { HostMessage } from "@huddle/protocol";
import type { SessionState } from "../../../core/session";
import type { OwnerRequest } from "../../../shared/api";
import { api } from "../api";
import { failureReason } from "./jobReason";

type Tab = "approvals" | "questions" | "activity" | "jobs";

export function Owner({ s }: { s: SessionState }) {
  const [tab, setTab] = useState<Tab>(s.approvals.length ? "approvals" : "questions");
  const tabs: { id: Tab; label: string }[] = [
    { id: "approvals", label: `Approvals${s.approvals.length ? ` (${s.approvals.length})` : ""}` },
    { id: "questions", label: "Open questions" },
    { id: "activity", label: "Activity" },
    { id: "jobs", label: "Build jobs" },
  ];
  return (
    <div>
      <h1 className="page-title">Owner</h1>
      <div className="tabs">
        {tabs.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === "approvals" && <Approvals s={s} />}
      {tab === "questions" && <OpenQuestions />}
      {tab === "activity" && <Activity />}
      {tab === "jobs" && <Jobs />}
    </div>
  );
}

/** Loads one owner list, with a Refresh button. */
function useOwnerList<T extends HostMessage["type"]>(request: OwnerRequest, type: T) {
  const [data, setData] = useState<Extract<HostMessage, { type: T }> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api().ownerRequest(request);
    if ("error" in r) setError(r.error);
    else if (r.type === type) {
      setData(r as Extract<HostMessage, { type: T }>);
      setError(null);
    } else if (r.type === "error") setError(r.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(request), type]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, reload: load };
}

function Approvals({ s }: { s: SessionState }) {
  const [notes, setNotes] = useState<Record<number, string>>({});
  if (!s.approvals.length) return <div className="card empty">Nothing waiting for your approval.</div>;
  return (
    <div className="stack">
      {s.approvals.map((a) => (
        <div key={a.approvalId} className="card stack">
          <h2>The {a.requestedBy} asks to: {a.what}</h2>
          <p>
            <b>Why:</b> {a.why}
          </p>
          <input type="text" placeholder="A note with your decision (optional)" value={notes[a.approvalId] ?? ""} onChange={(e) => setNotes({ ...notes, [a.approvalId]: e.target.value })} />
          <div className="row">
            <button className="primary" onClick={() => void api().approvalDecision(a.approvalId, true, notes[a.approvalId]?.trim() || undefined)}>
              Approve
            </button>
            <button className="danger" onClick={() => void api().approvalDecision(a.approvalId, false, notes[a.approvalId]?.trim() || undefined)}>
              Decline
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Open questions grouped by feature (product 0003 decision 10): a box per feature in plan order, "General" last. */
function OpenQuestions() {
  const { data, error, reload } = useOwnerList({ type: "questions.byFeature" }, "feature.questions");
  const [handTo, setHandTo] = useState<Record<number, string>>({});
  return (
    <div className="stack">
      <div className="spread">
        <h2>Open questions by feature</h2>
        <button onClick={() => void reload()}>Refresh</button>
      </div>
      {error && <div className="error">{error}</div>}
      {data && data.groups.length === 0 && <div className="card empty">No questions yet.</div>}
      {data?.groups.map((g) => (
        <details key={g.key ?? "general"} className="card qgroup" open={g.unanswered.length > 0}>
          <summary>
            <b>{g.name}</b>{" "}
            <span className={`pill ${g.unanswered.length ? "warn" : "ok"}`}>
              {g.unanswered.length}/{g.unanswered.length + g.answered.length} unanswered
            </span>
          </summary>
          {g.unanswered.length > 0 && (
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Question</th>
                  <th>State</th>
                  <th>With</th>
                  <th>Waiting since</th>
                  <th>Hand on</th>
                </tr>
              </thead>
              <tbody>
                {g.unanswered.map((q) => (
                  <tr key={q.id}>
                    <td>Q{q.id}</td>
                    <td>
                      <div className="muted small">{q.topic}</div>
                      {q.text}
                    </td>
                    <td data-label="State">{q.state}</td>
                    <td data-label="With">{q.assignedTo ?? (q.target ? `kept for ${q.target}` : q.heldOn.length ? `held on ${q.heldOn.map((h) => `Q${h}`).join(", ")}` : "—")}</td>
                    <td className="small" data-label="Waiting since">{new Date(q.waitingSince).toLocaleString()}</td>
                    <td data-label="Hand on">
                      <div className="row">
                        <input type="text" style={{ width: 110 }} placeholder="name or empty" value={handTo[q.id] ?? ""} onChange={(e) => setHandTo({ ...handTo, [q.id]: e.target.value })} />
                        <button
                          onClick={async () => {
                            const to = handTo[q.id]?.trim();
                            await api().ownerRequest({ type: "question.handOn", questionId: q.id, ...(to ? { to } : {}) });
                            void reload();
                          }}
                        >
                          Hand on
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {g.answered.length > 0 && (
            <details className="answered">
              <summary className="small">Answered ({g.answered.length})</summary>
              <ul>
                {g.answered.map((a) => (
                  <li key={a.questionId} className="small">
                    <b>Q{a.questionId}</b> {a.text} <span className="muted">→ {a.by}:</span> {a.answer} <span className="muted">({new Date(a.at).toLocaleString()})</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </details>
      ))}
    </div>
  );
}

function Activity() {
  const { data, error, reload } = useOwnerList({ type: "activity.list", limit: 100 }, "activity");
  return (
    <div className="card">
      <div className="spread">
        <h2>Activity</h2>
        <button onClick={() => void reload()}>Refresh</button>
      </div>
      {error && <div className="error">{error}</div>}
      {data && (
        <table>
          <tbody>
            {data.entries.map((e, i) => (
              <tr key={i}>
                <td className="small muted meta" style={{ whiteSpace: "nowrap" }}>
                  {new Date(e.at).toLocaleString()}
                </td>
                <td className="meta">{e.kind}</td>
                <td className="meta">{e.developer ?? ""}</td>
                <td>
                  {e.questionId ? `Q${e.questionId} ` : ""}
                  {e.text}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Jobs() {
  const { data, error, reload } = useOwnerList({ type: "jobs.list" }, "jobs");
  return (
    <div className="card">
      <div className="spread">
        <h2>Build jobs</h2>
        <button onClick={() => void reload()}>Refresh</button>
      </div>
      {error && <div className="error">{error}</div>}
      {data && data.jobs.length === 0 && <p className="muted">No build jobs.</p>}
      {data && data.jobs.length > 0 && (
        <div className="jobs">
          {data.jobs.map((j) => {
            const failed = j.state === "done" && j.exitCode !== 0;
            const reason = failed && j.tail ? failureReason(j.tail) : null;
            return (
              <details key={j.id} className={`job ${failed ? "failed" : ""}`}>
                <summary>
                  <span className="meta">#{j.id}</span> <span className="job-what">{j.what}</span>
                  <div className="small muted">
                    {j.queuedBy} · {j.state}
                    {j.exitCode !== null ? ` (exit ${j.exitCode})` : ""} · {new Date(j.queuedAt).toLocaleString()}
                  </div>
                  {reason && <div className="job-reason">{reason}</div>}
                </summary>
                {j.tail ? <pre className="job-tail">{j.tail}</pre> : <p className="muted small">{j.state === "done" ? "No output." : "The output shows here when it's done."}</p>}
                {(j.state === "waiting" || j.state === "running") && (
                  <button
                    className="danger"
                    onClick={async () => {
                      await api().ownerRequest({ type: "job.cancel", jobId: j.id });
                      void reload();
                    }}
                  >
                    Cancel
                  </button>
                )}
              </details>
            );
          })}
        </div>
      )}
    </div>
  );
}
