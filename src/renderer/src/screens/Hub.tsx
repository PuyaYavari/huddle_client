// The hub owner's Hub section (client 0006 decision 1, hub 0001 decision 11): Projects (add with
// the folder check and a starter huddle.json, start/stop, idle time, always on, the lead's model
// and effort, the builder, uptime, usage, remove), Users (invite with projects and roles, sign out
// a device, remove), Access (people × projects: none / developer / owner) and Activity.
import { useCallback, useEffect, useState } from "react";
import type { HubMessage, HubView } from "@huddle/protocol";
import { inviteMessage } from "../../../core/invite";
import type { HubOwnerRequest, HubState } from "../../../shared/api";
import { api } from "../api";
import { DeviceList } from "./Devices";
import { Publish, SETUP_TEXT, StartProject, Steps } from "./StartProject";

export type HubTab = "projects" | "users" | "access" | "activity";
type Tab = HubTab;
type Role = "owner" | "developer";

/** A hub request; returns the reply, or shows its error through `fail`. */
export async function ask(m: HubOwnerRequest, fail: (e: string | null) => void): Promise<HubMessage | null> {
  const r = await api().hubRequest(m);
  if ("error" in r) {
    fail(r.error);
    return null;
  }
  fail(null);
  return r;
}

export function Hub({ hub, startTab = "projects", openProject }: { hub: HubState; startTab?: Tab; openProject: (id: string) => void }) {
  const [tab, setTab] = useState<Tab>(startTab);
  const view = hub.view;
  const tabs: { id: Tab; label: string }[] = [
    { id: "projects", label: "Projects" },
    { id: "users", label: "Users" },
    { id: "access", label: "Access" },
    { id: "activity", label: "Activity" },
  ];
  return (
    <div>
      <h1 className="page-title">Hub</h1>
      {view?.paused && (
        <div className="notice">
          Every lead is paused until {new Date(view.paused.until).toLocaleString()}: {view.paused.reason}
        </div>
      )}
      <div className="tabs">
        {tabs.map((t) => (
          <button key={t.id} className={`tab ${tab === t.id ? "active" : ""}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>
      {!view ? (
        <div className="card empty">Loading the hub…</div>
      ) : (
        <>
          {tab === "projects" && <Projects view={view} local={hub.local === true} openProject={openProject} />}
          {tab === "users" && <Users view={view} address={hub.address} />}
          {tab === "access" && <Access view={view} />}
          {tab === "activity" && <Activity />}
        </>
      )}
    </div>
  );
}

// ---- Projects ------------------------------------------------------------------------

function uptime(since: string | null): string {
  if (!since) return "";
  const m = Math.round((Date.now() - new Date(since).getTime()) / 60_000);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}

function Projects({ view, local, openProject }: { view: HubView; local: boolean; openProject: (id: string) => void }) {
  const [form, setForm] = useState<"start" | "add" | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const close = (note?: string) => {
    setForm(null);
    setSaved(note ?? null);
  };
  return (
    <div className="stack">
      {form === null && (
        <div className="row">
          <button className="primary" onClick={() => setForm("start")}>
            Start a project
          </button>
          <button onClick={() => setForm("add")}>Add an existing project</button>
          {saved && <span className="muted small">{saved}</span>}
        </div>
      )}
      {form === "start" && <StartProject local={local} close={() => close()} started={openProject} />}
      {form === "add" && <AddProject close={close} />}
      {view.projects.length === 0 && <div className="card empty">No projects yet.</div>}
      {view.projects.map((p) =>
        p.setup ? <SetupRow key={p.id} p={p} open={() => openProject(p.id)} /> : <ProjectRow key={p.id} p={p} usage={view.usage.filter((u) => u.projectId === p.id)} />,
      )}
    </div>
  );
}

/** A project that is still being set up (client 0009): only its state and the way back into it. */
function SetupRow({ p, open }: { p: HubView["projects"][number]; open: () => void }) {
  return (
    <div className="card stack" aria-label={`Project ${p.name}`}>
      <div className="spread">
        <h2>{p.name}</h2>
        <span className={`pill ${p.setup === "failed" ? "bad" : "warn"}`}>{SETUP_TEXT[p.setup!]}</span>
      </div>
      <div className="small muted">
        <code>{p.root}</code>
      </div>
      <div className="row">
        <button onClick={open}>{p.setup === "setting-up" ? "Continue the setup" : "Open"}</button>
      </div>
    </div>
  );
}

function ProjectRow({ p, usage }: { p: HubView["projects"][number]; usage: HubView["usage"] }) {
  const [error, setError] = useState<string | null>(null);
  const [idle, setIdle] = useState(String(p.idleMinutes));
  const [model, setModel] = useState(p.settings.model ?? "");
  const [effort, setEffort] = useState<NonNullable<HubView["projects"][number]["settings"]["effort"]> | "">(p.settings.effort ?? "");
  const [builder, setBuilder] = useState(p.settings.builder);
  const cost = usage.reduce((n, u) => n + u.cost, 0);
  const tokens = usage.reduce((n, u) => n + u.tokensIn + u.tokensOut, 0);
  const dirty = idle !== String(p.idleMinutes) || model !== (p.settings.model ?? "") || effort !== (p.settings.effort ?? "") || builder !== p.settings.builder;
  const running = p.state === "running" || p.state === "starting";
  const [publishing, setPublishing] = useState(false);
  // A local project also keeps the steps of its creation: only steps with a GitHub choice are a publishing.
  const steps = p.localOnly && p.progress?.github ? p.progress.steps : undefined;
  const failed = steps?.some((x) => x.state === "failed") === true;
  return (
    <div className="card stack" aria-label={`Project ${p.name}`}>
      <div className="spread">
        <h2>
          {p.name} <span className="muted small">/p/{p.id}/</span>
        </h2>
        <span className="small">
          <span className={`dot ${p.state === "running" ? "ok" : p.state === "failed" ? "bad" : p.state === "asleep" ? "" : "warn"}`} />
          {p.state}
          {p.state === "running" && p.startedAt ? ` · up ${uptime(p.startedAt)}` : ""}
          {p.state === "stopping" && p.waitingFor.length ? ` · waiting for the ${p.waitingFor.join(" and ")}` : ""}
        </span>
      </div>
      <div className="small muted">
        <code>{p.root}</code>
        {p.connected.length ? ` · connected: ${p.connected.join(", ")}` : ""} · last 30 days: {tokens.toLocaleString()} tokens, ~${cost.toFixed(2)}
      </div>
      {p.error && (
        <details>
          <summary className="error">It failed to start</summary>
          <pre className="output">{p.error}</pre>
        </details>
      )}
      <div className="row">
        <label className="row">
          Stop after
          <input type="number" min={5} style={{ width: 80 }} value={idle} disabled={p.alwaysOn} onChange={(e) => setIdle(e.target.value)} aria-label="Idle minutes" />
          min idle
        </label>
        <label className="row">
          <input type="checkbox" checked={p.alwaysOn} onChange={(e) => void ask({ type: "hub.project.update", projectId: p.id, alwaysOn: e.target.checked }, setError)} /> Always on
        </label>
        <label className="row">
          Model
          <input type="text" style={{ width: 170 }} placeholder="default" value={model} onChange={(e) => setModel(e.target.value)} aria-label="Model" />
        </label>
        <label className="row">
          Effort
          <select value={effort} onChange={(e) => setEffort(e.target.value as typeof effort)} aria-label="Effort">
            <option value="">default</option>
            {(["low", "medium", "high", "xhigh", "max"] as const).map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          <input type="checkbox" checked={builder} onChange={(e) => setBuilder(e.target.checked)} /> Builder
        </label>
        {dirty && (
          <button
            className="primary"
            onClick={() => {
              const n = Number(idle);
              if (!Number.isInteger(n) || n < 5) return setError("The idle time is a whole number of minutes, at least 5.");
              void ask(
                {
                  type: "hub.project.update",
                  projectId: p.id,
                  idleMinutes: n,
                  settings: { builder, ...(model.trim() ? { model: model.trim() } : {}), ...(effort ? { effort } : {}) },
                },
                setError,
              );
            }}
          >
            Save
          </button>
        )}
      </div>
      {dirty && <p className="muted small">The model, effort and builder apply at the project's next start.</p>}
      <div className="row">
        {running ? (
          <button onClick={() => confirm(`Stop ${p.name}? The lead and builder finish what they're doing first; people connected are told.`) && void ask({ type: "hub.project.stop", projectId: p.id }, setError)}>
            Stop
          </button>
        ) : (
          <button disabled={p.state === "stopping"} onClick={() => void ask({ type: "hub.project.start", projectId: p.id }, setError)}>
            Start
          </button>
        )}
        <button
          className="danger"
          onClick={() => confirm(`Remove ${p.name} from the hub? Its data and folder stay on disk; people lose access.`) && void ask({ type: "hub.project.remove", projectId: p.id }, setError)}
        >
          Remove
        </button>
        {p.localOnly && !publishing && !steps && <button onClick={() => setPublishing(true)}>Publish to GitHub</button>}
      </div>
      {steps && <Steps title={failed ? "Publishing to GitHub stopped" : "Publishing to GitHub"} steps={steps} />}
      {p.localOnly && ((publishing && !steps) || failed) && <Publish p={p} close={steps ? undefined : () => setPublishing(false)} />}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

function AddProject({ close }: { close: (note?: string) => void }) {
  const [name, setName] = useState("");
  const [root, setRoot] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [starter, setStarter] = useState<{ projectId: string; text: string } | null>(null);
  if (starter)
    return (
      <div className="card stack">
        <h2>A huddle.json for {name}</h2>
        <p className="muted small">The project has no huddle.json yet. Here is one guessed from its files: the commands developers may be asked to run and what they need. Edit it, then save: the lead commits it.</p>
        <textarea rows={14} className="mono" value={starter.text} onChange={(e) => setStarter({ ...starter, text: e.target.value })} aria-label="huddle.json" />
        {error && <div className="error">{error}</div>}
        <div className="row">
          <button
            className="primary"
            onClick={async () => {
              if (await ask({ type: "hub.project.huddleJson", projectId: starter.projectId, text: starter.text }, setError)) {
                close(`${name} added; its huddle.json is saved and the lead will commit it.`);
              }
            }}
          >
            Save huddle.json
          </button>
          <button
            onClick={() => close(`${name} added without a huddle.json.`)}
          >
            Skip
          </button>
        </div>
      </div>
    );
  return (
    <div className="card stack">
      <h2>Add an existing project</h2>
      <input type="text" placeholder="Its name, e.g. Game" value={name} onChange={(e) => setName(e.target.value)} aria-label="Project name" />
      <div className="row" style={{ flexWrap: "nowrap" }}>
        <input type="text" placeholder="Its root folder (a git repository with a remote)" value={root} onChange={(e) => setRoot(e.target.value)} aria-label="Root folder" />
        <button
          onClick={async () => {
            const picked = await api().pickFolder(root, "The project's root folder");
            if (picked) setRoot(picked);
          }}
        >
          Browse…
        </button>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="row">
        <button
          className="primary"
          disabled={!name.trim() || !root.trim()}
          onClick={async () => {
            const r = await ask({ type: "hub.project.add", name: name.trim(), root: root.trim() }, setError);
            if (r?.type !== "hub.project") return;
            if (r.starter) setStarter({ projectId: r.projectId, text: r.starter });
            else close(`${name} added.`);
          }}
        >
          Add
        </button>
        <button onClick={() => close()}>Cancel</button>
      </div>
    </div>
  );
}

// ---- Users ---------------------------------------------------------------------------

function Users({ view, address }: { view: HubView; address: string }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="stack">
      <Invite view={view} address={address} />
      <div className="card">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Devices</th>
              <th>Last seen</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {view.people.map((p) => (
              <tr key={p.id}>
                <td>
                  <span className={`dot ${p.online ? "ok" : ""}`} />
                  {p.name} {p.hubOwner && <span className="pill">hub owner</span>} {p.online && <span className="muted small">online</span>}
                </td>
                <td className="small" data-label="Devices">
                  {p.devices ? (
                    <DeviceList
                      personId={p.id}
                      devices={p.devices}
                      onRevoke={(personId, kind) =>
                        confirm(`Sign out ${p.name}'s ${kind === "pc" ? "PC" : "phone"}? ${kind === "pc" ? "They need a new invite to come back on it." : "They can pair it again from their PC."}`) &&
                        void ask({ type: "hub.device.revoke", personId, kind }, setError)
                      }
                    />
                  ) : (
                    (p.device ?? "—")
                  )}
                </td>
                <td className="small" data-label="Last seen">{p.lastSeen ? new Date(p.lastSeen).toLocaleString() : "never"}</td>
                <td>
                  {!p.hubOwner && (
                    <div className="row">
                      <button onClick={() => confirm(`Sign out all of ${p.name}'s devices? They need a new invite to come back.`) && void ask({ type: "hub.person.revoke", personId: p.id }, setError)}>
                        Sign out
                      </button>
                      <button className="danger" onClick={() => confirm(`Remove ${p.name} from the hub and every project?`) && void ask({ type: "hub.person.remove", personId: p.id }, setError)}>
                        Remove
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {error && <div className="error">{error}</div>}
      </div>
    </div>
  );
}

function Invite({ view, address }: { view: HubView; address: string }) {
  const [name, setName] = useState("");
  const [grants, setGrants] = useState<Record<string, Role | "">>({});
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <div className="card stack">
      <h2>Invite someone</h2>
      <p className="muted small">Also for a new device of someone already here: their old device is signed out when they join.</p>
      <input type="text" placeholder="Their name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Their name" />
      {view.projects.length > 0 && (
        <div className="row">
          {view.projects.map((p) => (
            <label key={p.id} className="row">
              {p.name}
              <select value={grants[p.id] ?? ""} onChange={(e) => setGrants({ ...grants, [p.id]: e.target.value as Role | "" })} aria-label={`Role on ${p.name}`}>
                <option value="">no access</option>
                <option value="developer">developer</option>
                <option value="owner">owner</option>
              </select>
            </label>
          ))}
        </div>
      )}
      <div className="row">
        <button
          className="primary"
          disabled={!name.trim()}
          onClick={async () => {
            const list = Object.entries(grants)
              .filter((g): g is [string, Role] => g[1] !== "")
              .map(([projectId, role]) => ({ projectId, role }));
            const r = await ask({ type: "hub.invite.create", name: name.trim(), grants: list }, setError);
            if (r?.type === "hub.invite") {
              setMessage(inviteMessage(address, r.code, r.expiresAt));
              setCopied(false);
            }
          }}
        >
          Create invite
        </button>
      </div>
      {error && <div className="error">{error}</div>}
      {message && (
        <div className="stack">
          <pre className="context">{message}</pre>
          <div>
            <button
              onClick={() => {
                void api().copyText(message);
                setCopied(true);
              }}
            >
              {copied ? "Copied" : "Copy message"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Access --------------------------------------------------------------------------

function Access({ view }: { view: HubView }) {
  const [error, setError] = useState<string | null>(null);
  const roleOf = (personId: number, projectId: string) => view.access.find((a) => a.personId === personId && a.projectId === projectId)?.role ?? "";
  if (!view.projects.length) return <div className="card empty">No projects yet.</div>;
  return (
    <div className="card">
      <table aria-label="Access">
        <thead>
          <tr>
            <th>Person</th>
            {view.projects.map((p) => (
              <th key={p.id}>{p.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.people.map((person) => (
            <tr key={person.id}>
              <td className="person">{person.name}</td>
              {view.projects.map((p) => (
                <td key={p.id} data-label={p.name}>
                  {person.hubOwner ? (
                    <span className="muted small">owner (hub owner)</span>
                  ) : (
                    <select
                      value={roleOf(person.id, p.id)}
                      aria-label={`${person.name} on ${p.name}`}
                      onChange={(e) => void ask({ type: "hub.access.set", personId: person.id, projectId: p.id, role: (e.target.value || null) as Role | null }, setError)}
                    >
                      <option value="">none</option>
                      <option value="developer">developer</option>
                      <option value="owner">owner</option>
                    </select>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">A change applies at once: someone who loses access, or whose role changes, is disconnected from that project.</p>
      {error && <div className="error">{error}</div>}
    </div>
  );
}

// ---- Activity ------------------------------------------------------------------------

function Activity() {
  const [entries, setEntries] = useState<Extract<HubMessage, { type: "hub.activity" }>["entries"]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await ask({ type: "hub.activity", limit: 200 }, setError);
    if (r?.type === "hub.activity") setEntries(r.entries);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <div className="stack">
      <div className="spread">
        <h2>Activity</h2>
        <button onClick={() => void load()}>Refresh</button>
      </div>
      {error && <div className="error">{error}</div>}
      <div className="card">
        {entries.length === 0 ? (
          <p className="muted">Nothing yet.</p>
        ) : (
          <table>
            <tbody>
              {entries.map((e, i) => (
                <tr key={i}>
                  <td className="small nowrap meta">{new Date(e.at).toLocaleString()}</td>
                  <td className="small meta">{e.projectId ?? ""}</td>
                  <td>{e.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
