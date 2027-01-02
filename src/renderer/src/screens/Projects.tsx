// Projects (client 0006): the picker (decision 10 of product 0004: cards with the name, your role,
// running or asleep, what waits for you), the switcher on top of the sidebar (decision 1: the
// current project, the others with their badges and a dot for unsent drafts, All projects), and
// the screen while a project's host wakes up or couldn't (decision 2).
import { useEffect, useRef, useState } from "react";
import type { ProjectCard } from "@huddle/protocol";
import type { HubState, Snapshot } from "../../../shared/api";
import { api } from "../api";
import { SETUP_TEXT } from "./StartProject";

const STATE_TEXT: Record<ProjectCard["state"], string> = {
  running: "Running",
  asleep: "Asleep: opens in a few seconds",
  starting: "Starting…",
  stopping: "Stopping",
  failed: "Couldn't start",
};

const stateDot = (s: ProjectCard["state"]) => (s === "running" ? "ok" : s === "failed" ? "bad" : s === "asleep" ? "" : "warn");

export function Picker({ hub, openHub }: { hub: HubState; openHub?: () => void }) {
  const owner = hub.person?.hubOwner;
  return (
    <div className="stack">
      <div className="spread">
        <h1>Your projects</h1>
        {owner && openHub && <button onClick={openHub}>Manage the hub</button>}
      </div>
      {hub.notice && <div className="notice">{hub.notice}</div>}
      {hub.connection !== "connected" && (
        <div className="card muted">
          {hub.connection === "refused"
            ? hub.refusedMessage
            : hub.connection === "offline"
              ? `The hub is offline. Retrying${hub.retryInMs ? ` in ${Math.round(hub.retryInMs / 1000)} s` : ""}…`
              : "Connecting to the hub…"}
        </div>
      )}
      {hub.connection === "connected" && hub.projects.length === 0 && (
        <div className="card empty">{owner ? "No projects yet: start or add one in the hub (Manage the hub → Projects)." : "No projects yet: ask the hub owner for access."}</div>
      )}
      <div className="project-grid" role="list" aria-label="Projects">
        {hub.projects.map((p) => (
          <button key={p.id} role="listitem" className="project-card" onClick={() => void api().openProject(p.id)}>
            <div className="spread">
              <b className="project-name">{p.name}</b>
              {p.waiting > 0 && <span className="badge warn" title={`${p.waiting} question${p.waiting > 1 ? "s" : ""} waiting for you`}>{p.waiting}</span>}
            </div>
            <div className="small muted">{p.role === "owner" ? "Owner" : "Developer"}</div>
            {p.setup && (
              <div>
                <span className={`pill ${p.setup === "failed" ? "bad" : "warn"}`}>{SETUP_TEXT[p.setup]}</span>
              </div>
            )}
            <div className="small" hidden={p.setup !== undefined}>
              <span className={`dot ${stateDot(p.state)}`} />
              {STATE_TEXT[p.state]}
              {p.activity && <span className="pill ok activity">{p.activity === "building" ? "Building" : "Lead working"}</span>}
            </div>
            {hub.drafts.includes(p.id) && <div className="small muted">Unsent answers</div>}
            {p.waitingForPc ? <div className="small">{p.waitingForPc} waiting for your PC</div> : null}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The current project with ▾ on top of the sidebar; the list of projects with badges and "All projects". */
export function Switcher({ hub, current }: { hub: HubState; current: string | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const name = current ? (hub.projects.find((p) => p.id === current)?.name ?? current) : "All projects";
  const waitingElsewhere = hub.projects.filter((p) => p.id !== current).reduce((n, p) => n + p.waiting, 0);
  return (
    <div className="switcher" ref={ref}>
      <button className="switcher-button" aria-haspopup="menu" aria-expanded={open} aria-label={`Project: ${name}`} onClick={() => setOpen(!open)}>
        <span className="brand-small">Huddle</span>
        <span className="switcher-name">{name}</span>
        {waitingElsewhere > 0 && <span className="badge warn">{waitingElsewhere}</span>}
        <span className="chev">▾</span>
      </button>
      {open && (
        <div className="switcher-menu" role="menu">
          {hub.projects.map((p) => (
            <button
              key={p.id}
              role="menuitem"
              className={p.id === current ? "active" : ""}
              onClick={() => {
                setOpen(false);
                void api().openProject(p.id);
              }}
            >
              <span className={`dot ${stateDot(p.state)}`} />
              <span className="grow">{p.name}</span>
              {p.setup && <span className="small muted">{SETUP_TEXT[p.setup].toLowerCase()}</span>}
              {p.activity && <span className="small muted">{p.activity === "building" ? "building" : "lead working"}</span>}
              {hub.drafts.includes(p.id) && <span className="draft-dot" title="Unsent answers" />}
              {p.waiting > 0 && <span className="badge warn">{p.waiting}</span>}
            </button>
          ))}
          <button
            role="menuitem"
            className="all"
            onClick={() => {
              setOpen(false);
              void api().showPicker();
            }}
          >
            All projects
          </button>
        </div>
      )}
    </div>
  );
}

/** While the project's host wakes up: "Starting X…" with a progress line; on failure the reason and Try again. */
export function Starting({ snap }: { snap: Snapshot }) {
  const st = snap.starting;
  if (!st) return <div className="empty">Opening…</div>;
  if (!st.error)
    return (
      <div className="starting">
        <h1>Starting {st.name}…</h1>
        <div className="progress-line" aria-label="Starting" />
        <p className="muted">The project's host is waking up; this takes a few seconds.</p>
      </div>
    );
  return (
    <div className="starting stack">
      <h1>{st.stopped ? `${st.name} was stopped` : `${st.name} couldn't open`}</h1>
      <div className="error">{st.error}</div>
      {st.log && (
        <details className="card">
          <summary>The host's last log lines</summary>
          <pre className="output">{st.log}</pre>
        </details>
      )}
      <div className="row">
        <button className="primary" onClick={() => void api().openProject(st.projectId)}>
          {st.stopped ? "Start again" : "Try again"}
        </button>
        <button onClick={() => void api().showPicker()}>All projects</button>
      </div>
    </div>
  );
}
