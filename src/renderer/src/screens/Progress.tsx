// Progress (client 0005 decisions 2, 6; product 0003 decisions 2-4, 9): everyone sees the
// features in three tabs, product features with their project features inside, each with a
// bar (milestones done / total) and unanswered / total questions; a row expands in place to
// its description, checklist and project features. Changed features are highlighted.
import { createContext, useContext, useState } from "react";
import type { AgentStatus, FeatureView } from "@huddle/protocol";
import type { SessionState } from "../../../core/session";
import { api } from "../api";
import { agentText } from "./Agents";
import { Markdown } from "./Markdown";

/** The builder at work, and how to open the agents panel on a feature (client 0008). */
const Building = createContext<{ builder?: AgentStatus; open: (feature: string) => void }>({ open: () => {} });

function samePath(a: string, b: string): boolean {
  const n = (p: string) => p.replace(/\\/g, "/").replace(/^\.?\//, "").toLowerCase();
  const x = n(a);
  const y = n(b);
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`);
}

/** Whether the builder works on this feature or one of its project features. */
export function buildingOn(f: FeatureView, all: FeatureView[], feature: string | undefined): boolean {
  if (!feature) return false;
  if (f.docs.some((d) => samePath(d, feature))) return true;
  return all.some((c) => c.parent === f.key && buildingOn(c, all, feature));
}

export type ProgressTab = "progress" | "notStarted" | "complete";

/** Which tab a top-level feature goes in (product 0003 decision 4). */
export function tabOf(f: FeatureView): ProgressTab {
  if (f.level === "plan") return "notStarted";
  if (/done|postponed|dropped/i.test(f.status)) return "complete";
  if (/not (started|scheduled)/i.test(f.status)) return "notStarted";
  return "progress";
}

/** Top-level rows: product features, plan items, and project features whose product feature isn't known. */
export function topLevel(features: FeatureView[], order: string[]): FeatureView[] {
  const keys = new Set(features.map((f) => f.key));
  const rank = (f: FeatureView) => {
    const i = order.indexOf(f.key);
    return i >= 0 ? i : order.length + 1;
  };
  return features.filter((f) => f.level !== "project" || !f.parent || !keys.has(f.parent)).sort((a, b) => rank(a) - rank(b) || a.key.localeCompare(b.key));
}

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

function Bar({ f }: { f: FeatureView }) {
  const total = f.milestones.length;
  const done = f.milestones.filter((m) => m.done).length;
  if (!total) return <span className="muted small">no milestones yet</span>;
  return (
    <span className="bar-wrap" title={`${done} of ${total} milestones done`}>
      <span className="bar" role="progressbar" aria-valuenow={done} aria-valuemax={total} aria-label={`${f.name} progress`}>
        <span style={{ width: `${(done / total) * 100}%` }} />
      </span>
      <span className="small">
        {done}/{total}
      </span>
    </span>
  );
}

function statusClass(status: string): string {
  if (/done/i.test(status)) return "ok";
  if (/dropped|postponed/i.test(status)) return "bad";
  if (/in progress/i.test(status)) return "warn";
  return "";
}

function Row({ f, all, highlight, isOwner, discuss, depth = 0 }: { f: FeatureView; all: FeatureView[]; highlight: string[]; isOwner: boolean; discuss: (key: string) => void; depth?: number }) {
  const [open, setOpen] = useState(false);
  const children = all.filter((c) => c.parent === f.key);
  const { builder, open: openAgents } = useContext(Building);
  const building = builder && buildingOn(f, all, builder.feature);
  const here = building && builder.feature && f.docs.some((d) => samePath(d, builder.feature!));
  return (
    <div className={`feature ${depth ? "child" : ""} ${highlight.includes(f.key) ? "highlight" : ""}`}>
      <button className="feature-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="chev">{open ? "▾" : "▸"}</span>
        <span className="feature-name">
          <span className="muted small">{f.key}</span> {f.name}
          {f.group && <span className="pill">{f.group}</span>}
        </span>
        {building && <span className="pill ok">Building</span>}
        <span className={`pill ${statusClass(f.status)}`}>{f.status}</span>
        <Bar f={f} />
        <span className="small muted" title="unanswered / all questions">
          {f.questions.unanswered}/{f.questions.total} questions
        </span>
      </button>
      {open && (
        <div className="feature-body">
          {here && (
            <div className="feature-building">
              Builder: {agentText(builder, Date.now())}{" "}
              <button className="link small" onClick={() => openAgents(builder.feature!)}>
                Progress notes
              </button>
            </div>
          )}
          {f.description ? <Markdown text={f.description} /> : <p className="muted">No description yet.</p>}
          {f.milestones.length > 0 && (
            <ul className="checklist">
              {f.milestones.map((m, i) => (
                <li key={i} className={m.done ? "done" : ""}>
                  {m.done ? "☑" : "☐"} {m.text}
                </li>
              ))}
            </ul>
          )}
          <p className="muted small">
            Updated {ago(f.updatedAt)}
            {f.docs.length > 0 && <> · {f.docs.join(", ")}</>}
            {isOwner && (
              <>
                {" · "}
                <button className="link small" onClick={() => discuss(f.key)}>
                  Discuss in Planning
                </button>
              </>
            )}
          </p>
          {children.map((c) => (
            <Row key={c.key} f={c} all={all} highlight={highlight} isOwner={isOwner} discuss={discuss} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

export function Progress({ s, discuss, openAgents }: { s: SessionState; discuss: (key: string) => void; openAgents: (feature: string) => void }) {
  const [tab, setTab] = useState<ProgressTab>("progress");
  const isOwner = s.me?.role === "owner";
  const o = s.overview;
  const tops = o ? topLevel(o.features, o.order) : [];
  const counts = { progress: 0, notStarted: 0, complete: 0 };
  for (const f of tops) counts[tabOf(f)]++;
  const shown = tops.filter((f) => tabOf(f) === tab);
  const builder = s.status?.agents?.find((a) => a.agent === "builder");
  return (
    <Building.Provider value={{ builder, open: openAgents }}>
    <div className="stack">
      <div className="spread">
        <h1 className="page-title">Progress</h1>
        {isOwner && (
          <button onClick={() => void api().refreshOverview()} title="Ask the lead to read the docs again">
            Refresh
          </button>
        )}
      </div>
      {!o ? (
        <div className="card empty">This host doesn't keep a feature overview yet.</div>
      ) : o.building || (!o.features.length && !o.order.length) ? (
        <div className="card empty">The lead is building the overview from the docs… Features appear here as it goes.</div>
      ) : (
        <>
          <div className="tabs" role="tablist">
            {(
              [
                ["progress", "In progress"],
                ["notStarted", "Not started yet"],
                ["complete", "Complete"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={`tab ${tab === id ? "active" : ""}`} onClick={() => setTab(id)}>
                {label} <span className="muted small">{counts[id]}</span>
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <div className="card empty">Nothing here.</div>
          ) : (
            <div className="card features">
              {shown.map((f) => (
                <Row key={f.key} f={f} all={o.features} highlight={s.highlight} isOwner={isOwner} discuss={discuss} />
              ))}
            </div>
          )}
        </>
      )}
    </div>
    </Building.Provider>
  );
}
