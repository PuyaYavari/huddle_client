// Client 0008: what the project's agents are doing. A short line in the status bar (the phone:
// under the title) for everyone; clicking it opens a panel with both agents, the builder's
// progress notes and, for owners, the step log and the token use of each run (product 0007).
import type { AgentStatus, HostMessage } from "@huddle/protocol";
import { useEffect, useState } from "react";
import type { SessionState } from "../../../core/session";
import { api } from "../api";

type AgentsReply = Extract<HostMessage, { type: "agents" }>;

/** After this long without a step, a working agent shows "thinking" (client 0008 decision 6). */
export const THINKING_AFTER_MS = 20_000;

/** "0008 offline villager life" from ".../0008-offline-villager-life/README.md". */
export function featureLabel(doc: string | undefined): string {
  if (!doc) return "";
  const parts = doc.replace(/\\/g, "/").split("/").filter((p) => p && !/\.md$/i.test(p));
  const last = parts[parts.length - 1] ?? doc;
  return last.replace(/-/g, " ");
}

function minutes(ms: number): string {
  const m = Math.floor(ms / 60_000);
  return m < 1 ? "under a minute" : m === 1 ? "1 min" : m < 90 ? `${m} min` : `${Math.round(m / 60)} h`;
}

/** What one agent is doing, in a few words (product 0007 decision 8). */
export function agentText(a: AgentStatus, now: number): string {
  if (a.state === "paused") return `paused${a.detail ? `: ${a.detail}` : ""}`;
  if (a.state === "waiting") return a.detail ?? "waiting";
  const last = a.lastStep ? new Date(a.lastStep.at).getTime() : new Date(a.since).getTime();
  if (!a.lastStep || now - last > THINKING_AFTER_MS) return `thinking (${minutes(now - last)} since the last step)`;
  return a.lastStep.text;
}

/** "Builder: edited Needs.java · 0008 offline villager life". */
export function agentLine(a: AgentStatus, now: number): string {
  const who = a.agent === "builder" ? "Builder" : "Lead";
  const f = featureLabel(a.feature);
  return `${who}: ${agentText(a, now)}${f ? ` · ${f}` : ""}`;
}

function useNow(every = 5000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}

function time(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

/** The short line; the builder's first, as it's usually the one people wait for. Nothing when both are idle. */
export function AgentsLine({ s, open }: { s: SessionState; open: () => void }) {
  const now = useNow();
  const agents = s.status?.agents ?? [];
  if (!agents.length) return null;
  const a = agents[0]!;
  const more = agents.length > 1 ? ` (+${agents[1]!.agent === "lead" ? "lead" : "builder"})` : "";
  return (
    <button className={`link small agents-line ${a.state}`} onClick={open} title="What the agents are doing">
      <span className={`dot ${a.state === "working" ? "ok" : "warn"}`} />
      <span className="agents-text">
        {agentLine(a, now)}
        {more}
      </span>
    </button>
  );
}

/** The panel over the current screen (product 0007 decision 7). */
export function AgentsPanel({ s, feature, close }: { s: SessionState; feature?: string; close: () => void }) {
  const now = useNow();
  const [reply, setReply] = useState<AgentsReply | null>(null);
  const [error, setError] = useState<string | null>(null);
  const agents = s.status?.agents ?? [];
  const key = JSON.stringify(agents.map((a) => [a.agent, a.state, a.feature, a.lastStep?.at, a.detail]));
  useEffect(() => {
    let live = true;
    void api()
      .ownerRequest({ type: "agents.get", ...(feature ? { feature } : {}) })
      .then((r) => {
        if (!live) return;
        if ("error" in r) setError(r.error);
        else if (r.type === "agents") {
          setReply(r);
          setError(null);
        }
      });
    return () => {
      live = false;
    };
  }, [key, feature]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
  const isOwner = s.me?.role === "owner";
  const runs = reply?.runs ?? [];
  const total = runs.reduce((t, r) => ({ in: t.in + r.tokensIn, out: t.out + r.tokensOut, cost: t.cost + r.cost }), { in: 0, out: 0, cost: 0 });
  return (
    <>
      <div className="scrim agents-scrim" onClick={close} />
      <aside className="agents-panel" role="dialog" aria-label="Agents">
        <div className="spread">
          <h2>Agents</h2>
          <button onClick={close} aria-label="Close">
            ✕
          </button>
        </div>
        {(["builder", "lead"] as const).map((who) => {
          const a = agents.find((x) => x.agent === who);
          return (
            <div key={who} className="card agent">
              <strong>{who === "builder" ? "Builder" : "Lead"}</strong>{" "}
              {a ? (
                <>
                  <span className={`pill ${a.state === "working" ? "ok" : "warn"}`}>{a.state}</span>
                  <div>{agentText(a, now)}</div>
                  <div className="muted small">
                    {a.feature ? `${featureLabel(a.feature)} · ` : ""}since {time(a.since)}
                  </div>
                </>
              ) : (
                <span className="muted">idle</span>
              )}
            </div>
          );
        })}
        {error && <p className="muted small">Couldn't load the details: {error}</p>}
        <h3>Progress notes{reply?.feature ? ` · ${featureLabel(reply.feature)}` : ""}</h3>
        {reply?.notes.length ? (
          <ul className="agent-notes">
            {[...reply.notes].reverse().map((n, i) => (
              <li key={i}>
                <span className="muted small">{time(n.at)}</span> {n.text}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No progress notes yet.</p>
        )}
        {isOwner && (
          <>
            <h3>Steps</h3>
            {reply?.steps?.length ? (
              <ul className="agent-steps">
                {[...reply.steps].reverse().map((st, i) => (
                  <li key={i}>
                    <span className="muted small">
                      {time(st.at)} · {st.agent}
                    </span>{" "}
                    {st.text}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No steps in the last 7 days.</p>
            )}
            <h3>Usage</h3>
            {runs.length ? (
              <>
                <ul className="agent-runs">
                  {[...runs].reverse().map((r, i) => (
                    <li key={i}>
                      <span className="muted small">
                        {time(r.startedAt)} · {r.agent}
                        {r.feature ? ` · ${featureLabel(r.feature)}` : ""}
                        {r.endedAt ? "" : " (running)"}
                      </span>{" "}
                      {r.tokensIn.toLocaleString()} in, {r.tokensOut.toLocaleString()} out · ${r.cost.toFixed(2)}
                    </li>
                  ))}
                </ul>
                <p className="muted small">
                  Last 7 days: {total.in.toLocaleString()} in, {total.out.toLocaleString()} out, ${total.cost.toFixed(2)} at API prices.
                </p>
              </>
            ) : (
              <p className="muted">No runs in the last 7 days.</p>
            )}
          </>
        )}
      </aside>
    </>
  );
}
