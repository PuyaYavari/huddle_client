// Starting a project (client 0009, product 0008), for the hub owner: the form in Hub > Projects
// (name and folder), the setup screen that replaces the project's sections until it's ready (the
// conversation with the lead, quick replies, the setup card, the creation's steps) and "Publish
// to GitHub" on a local project's card. The same on the PC and the phone.
import { useEffect, useMemo, useRef, useState } from "react";
import type { HubView, ProjectCard } from "@huddle/protocol";
// Only the setup's own rules: the whole protocol needs Node (the pass's signature), which a window doesn't have.
import { defaultRepos, githubProblem, RepoName, SetupFolder, type GithubChoice, type SetupStep } from "@huddle/protocol/setup";
import type { SessionState, SetupState } from "../../../core/session";
import type { Snapshot } from "../../../shared/api";
import { api } from "../api";
import { ask } from "./Hub";
import { Markdown } from "./Markdown";
import { Starting } from "./Projects";

type Card = SetupState["cards"][number];
type Progress = NonNullable<HubView["projects"][number]["progress"]>;

export const SETUP_TEXT: Record<NonNullable<ProjectCard["setup"]>, string> = {
  "setting-up": "Setting up",
  creating: "Being created",
  failed: "Creation stopped",
  "writing-docs": "Writing the docs",
};

// ---- the form ------------------------------------------------------------------------

/** The name, and the folder on the hub's computer, which follows the name until it's edited. */
export function StartProject({ local, close, started }: { local: boolean; close: () => void; started: (projectId: string) => void }) {
  const [name, setName] = useState("");
  const [root, setRoot] = useState("");
  const [edited, setEdited] = useState(false);
  /** The hub's answer for exactly this name and folder; null while it's asked. */
  const [checked, setChecked] = useState<{ root: string; problem: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    setChecked(null);
    const t = setTimeout(async () => {
      const r = await ask({ type: "hub.setup.check", name: name.trim(), ...(edited ? { root } : {}) }, (e) => current && setError(e));
      if (!current || r?.type !== "hub.setup.checked") return;
      setChecked({ root: r.root, problem: r.problem });
      if (!edited) setRoot(r.root);
    }, 250);
    return () => {
      current = false;
      clearTimeout(t);
    };
    // The folder only matters here once it's edited; until then it's the hub's suggestion.
  }, [name, edited, edited ? root : ""]);
  return (
    <div className="card stack">
      <h2>Start a project</h2>
      <p className="muted small">You talk it through with its lead first; the folders and repositories are created after you confirm.</p>
      <input type="text" placeholder="Its name, e.g. Game" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} aria-label="Project name" autoFocus />
      <div className="row nowrap">
        <input
          type="text"
          placeholder="Its folder on the hub's computer"
          value={root}
          onChange={(e) => {
            setEdited(true);
            setRoot(e.target.value);
          }}
          aria-label="Folder"
        />
        {local && (
          <button
            onClick={async () => {
              const picked = await api().pickFolder(root, "An empty folder for the new project");
              if (!picked) return;
              setEdited(true);
              setRoot(picked);
            }}
          >
            Browse…
          </button>
        )}
      </div>
      {name.trim() && checked?.problem && <div className="error">{checked.problem}</div>}
      {error && <div className="error">{error}</div>}
      <div className="row">
        <button
          className="primary"
          disabled={busy || !name.trim() || !checked || checked.problem !== null}
          onClick={async () => {
            setBusy(true);
            const r = await ask({ type: "hub.setup.start", name: name.trim(), root: checked!.root }, setError);
            setBusy(false);
            if (r?.type === "hub.project") started(r.projectId);
          }}
        >
          Start
        </button>
        <button onClick={close}>Cancel</button>
      </div>
    </div>
  );
}

// ---- GitHub --------------------------------------------------------------------------

interface GithubStatus {
  ready: boolean;
  reason: string | null;
  accounts: string[];
}

/** Whether gh is ready on the hub's computer; null while it's asked. */
function useGithub(): GithubStatus | null {
  const [status, setStatus] = useState<GithubStatus | null>(null);
  useEffect(() => {
    let current = true;
    void ask({ type: "hub.github" }, (e) => current && e && setStatus({ ready: false, reason: e, accounts: [] })).then((r) => {
      if (current && r?.type === "hub.github") setStatus({ ready: r.ready, reason: r.reason, accounts: r.accounts });
    });
    return () => {
      current = false;
    };
  }, []);
  return status;
}

/** Why this choice can't be used, or null. */
function choiceProblem(g: GithubChoice, folders: string[]): string | null {
  for (const n of [g.root, ...folders.map((f) => g.repos[f] ?? "")]) {
    const r = RepoName.safeParse(n);
    if (!r.success) return n ? `${n}: ${r.error.issues[0]!.message}` : "Every repository needs a name.";
  }
  return githubProblem(g, folders);
}

/** Account, visibility and repository names. What exists on GitHub already can't be changed. */
function GithubFields({ value, folders, accounts, created = [], onChange }: { value: GithubChoice; folders: string[]; accounts: string[]; created?: string[]; onChange: (g: GithubChoice) => void }) {
  const fixed = (repo: string) => created.some((c) => c.toLowerCase() === `${value.account}/${repo}`.toLowerCase());
  const names = [{ folder: null as string | null, repo: value.root, label: "Root repository" }, ...folders.map((f) => ({ folder: f as string | null, repo: value.repos[f] ?? "", label: `Repository for ${f}` }))];
  return (
    <div className="stack">
      <div className="row github-where">
        <select value={value.account} disabled={created.length > 0} onChange={(e) => onChange({ ...value, account: e.target.value })} aria-label="GitHub account">
          {[...new Set([value.account, ...accounts])].map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        <select value={value.visibility} disabled={created.length > 0} onChange={(e) => onChange({ ...value, visibility: e.target.value as GithubChoice["visibility"] })} aria-label="Visibility">
          <option value="private">private</option>
          <option value="public">public</option>
        </select>
      </div>
      <div className="repo-names">
        {names.map((n, i) => (
          <label key={n.folder ?? i}>
            <span className="small muted">{n.folder ? `${n.folder}/` : folders.length ? "the root" : "the repository"}</span>
            <input
              type="text"
              value={n.repo}
              disabled={fixed(n.repo)}
              aria-label={n.label}
              onChange={(e) => onChange(n.folder ? { ...value, repos: { ...value.repos, [n.folder]: e.target.value } } : { ...value, root: e.target.value })}
            />
          </label>
        ))}
      </div>
    </div>
  );
}

/** The repositories of a local-only project, created on GitHub now (decision 5); also its retry. */
export function Publish({ p, close }: { p: HubView["projects"][number]; close?: () => void }) {
  const github = useGithub();
  const [edited, setEdited] = useState<GithubChoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const folders = p.progress?.folders ?? [];
  const value: GithubChoice | null =
    edited ?? p.progress?.github ?? (github?.accounts[0] ? { account: github.accounts[0], visibility: "private", ...defaultRepos(p.name, folders, folders.length ? "multi" : "single") } : null);
  const problem = value && choiceProblem(value, folders);
  return (
    <div className="stack" aria-label="Publish to GitHub">
      {!github && <p className="muted small">Asking GitHub…</p>}
      {github && !github.ready && <div className="error">{github.reason}</div>}
      {github?.ready && value && (
        <>
          <p className="small muted">Creates these repositories and pushes the project to them. Its agents finish what they're doing first.</p>
          <GithubFields value={value} folders={folders} accounts={github.accounts} created={p.progress?.created} onChange={setEdited} />
        </>
      )}
      {(error ?? problem) && <div className="error">{error ?? problem}</div>}
      <div className="row">
        <button className="primary" disabled={!github?.ready || !value || problem !== null} onClick={() => void ask({ type: "hub.project.publish", projectId: p.id, github: value! }, setError)}>
          {close ? "Create on GitHub" : "Retry"}
        </button>
        {close && <button onClick={close}>Cancel</button>}
      </div>
    </div>
  );
}

// ---- the steps -----------------------------------------------------------------------

const STEP_MARK: Record<SetupStep["state"], string> = { waiting: "○", running: "…", done: "✓", failed: "✕" };

export function Steps({ title, steps }: { title: string; steps: SetupStep[] }) {
  return (
    <div>
      <h3 className="steps-title">{title}</h3>
      <ul className="setup-steps" aria-label={title}>
        {steps.map((s) => (
          <li key={s.key} className={s.state}>
            <span aria-hidden>{STEP_MARK[s.state]}</span>
            <span>
              {s.label}
              <span className="sr-only"> ({s.state})</span>
              {s.error && <div className="step-error">{s.error}</div>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---- the setup screen ----------------------------------------------------------------

export function SetupScreen({ snap, card }: { snap: Snapshot; card: ProjectCard }) {
  const project = snap.hub?.view?.projects.find((p) => p.id === card.id);
  const s = snap.session;
  const connected = s?.connection === "connected";
  const [error, setError] = useState<string | null>(null);
  const discussing = card.setup === "setting-up";
  useEffect(() => {
    if (!discussing || !connected) return;
    void api().loadSetup();
    void api().planningVisible(true);
    return () => void api().planningVisible(false);
  }, [discussing, connected, card.id]);
  const confirmed = s?.setup !== null && s?.setup !== undefined && s.setup.state !== "discussing";
  return (
    <div className="setup-screen">
      <div className="spread">
        <h1>
          {discussing ? "Set up" : "Creating"} {card.name}
        </h1>
        {discussing && !confirmed && (
          <span className="row">
            <button disabled={!connected || s?.setup?.state !== "discussing"} onClick={() => void api().showSetup()} title="The lead makes the setup from what it knows so far">
              Show the setup
            </button>
            <button className="danger" onClick={() => confirm("Delete this setup and its discussion?") && void ask({ type: "hub.setup.cancel", projectId: card.id }, setError)}>
              Cancel
            </button>
          </span>
        )}
      </div>
      {error && <div className="error">{error}</div>}
      {!discussing ? (
        <div className="pane-scroll">
          <Creation card={card} progress={project?.progress ?? null} stuck={project?.stuck === true} paused={snap.hub?.view?.paused ?? null} />
        </div>
      ) : s?.setup && s.planning.open?.topic.id === s.setup.topicId ? (
        <SetupTalk s={s} setup={s.setup} />
      ) : s ? (
        <p className="muted">{s.connection === "offline" ? "The project is offline; it comes back by itself." : "Opening the conversation…"}</p>
      ) : (
        <Starting snap={snap} />
      )}
    </div>
  );
}

/** The conversation with the lead: messages and setup cards in the order they came. */
function SetupTalk({ s, setup }: { s: SessionState; setup: SetupState }) {
  const open = s.planning.open!;
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const items = [
    ...open.messages.map((m) => ({ key: `m${m.id}`, after: m.id, order: 0, m, c: null as Card | null })),
    ...setup.cards.map((c) => ({ key: `c${c.id}`, after: c.afterMessage, order: c.id, m: null, c: c as Card | null })),
  ].sort((a, b) => a.after - b.after || a.order - b.order);
  const last = open.messages.at(-1);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [items.length]);
  const talking = setup.state === "discussing";
  // A card is an answer too: nothing is owed until the owner writes after it.
  const answered = setup.cards.some((c) => c.state === "shown" && c.afterMessage >= (last?.id ?? 0));
  const paused = s.status?.state === "paused";
  return (
    <div className="conversation">
      <div className="messages" ref={list}>
        {items.map((it, i) =>
          it.m ? (
            <div key={it.key} className={`msg ${it.m.from}`}>
              <div className="small muted">{it.m.from === "owner" ? "You" : i === 0 ? "Huddle" : "Lead"}</div>
              {it.m.from === "lead" ? <Markdown text={it.m.text} /> : <div style={{ whiteSpace: "pre-wrap" }}>{it.m.text}</div>}
              {talking && it.m === last && it.m.quickReplies?.length ? (
                <div className="row quick-replies" role="group" aria-label="Quick replies">
                  {it.m.quickReplies.map((q, n) => (
                    <button key={q} onClick={() => void api().sendTopic(q)}>
                      {q}
                      {n === 0 && <span className="recommended">Recommended</span>}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : it.c!.state === "shown" && talking ? (
            <SetupCardView key={it.key} name={setup.name} c={it.c!} />
          ) : (
            <details key={it.key} className="card setup-card old">
              <summary>{it.c!.state === "confirmed" ? "The setup you confirmed" : "An earlier setup"}</summary>
              <CardFacts c={it.c!} />
            </details>
          ),
        )}
        {talking && paused ? (
          <p className="muted small">The lead is paused{s.status?.reason ? `: ${s.status.reason}` : ""}. It goes on by itself.</p>
        ) : talking && ((last?.from === "owner" && !answered) || open.leadWorking) ? (
          <p className="muted small waiting" role="status">
            The lead is thinking…
          </p>
        ) : null}
        {!talking && <p className="muted small">Confirmed: the project is being created…</p>}
      </div>
      {talking && (
        <div className="compose">
          <textarea placeholder="Write a message…" value={text} onChange={(e) => setText(e.target.value)} />
          <button
            className="primary"
            disabled={!text.trim() || s.connection !== "connected"}
            onClick={() => {
              void api().sendTopic(text.trim());
              setText("");
            }}
          >
            Send
          </button>
        </div>
      )}
    </div>
  );
}

function CardFacts({ c, folders }: { c: Card; folders?: React.ReactNode }) {
  const { goal, users, layout, projects, decisions, undecided } = c.card;
  return (
    <div className="stack">
      <p>{goal}</p>
      {users && (
        <p>
          <b>For:</b> {users}
        </p>
      )}
      <p className="small muted">{layout === "multi" ? "A root repository with a submodule per project:" : "One repository:"}</p>
      {folders ?? (
        <ul className="setup-projects">
          {projects.map((p) => (
            <li key={p.folder}>
              <b>{layout === "multi" ? `${p.folder}/` : p.name}</b> {p.role} <span className="muted">{p.stack || "stack to be decided"}</span>
            </li>
          ))}
        </ul>
      )}
      {decisions.length > 0 && (
        <details>
          <summary>Decided ({decisions.length})</summary>
          <ul>
            {decisions.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </details>
      )}
      {undecided.length > 0 && (
        <details open>
          <summary>To be decided ({undecided.length})</summary>
          <ul>
            {undecided.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** The newest setup card: names and GitHub can be edited here, the rest by telling the lead (decision 3). */
function SetupCardView({ name, c }: { name: string; c: Card }) {
  const multi = c.card.layout === "multi";
  const github = useGithub();
  const [onGithub, setOnGithub] = useState(true);
  const [editing, setEditing] = useState(false);
  /** New folder names by the lead's ones, and the GitHub fields that were changed (repositories by the lead's folders). */
  const [renamed, setRenamed] = useState<Record<string, string>>({});
  const [picked, setPicked] = useState<{ account?: string; visibility?: GithubChoice["visibility"]; root?: string; repos: Record<string, string> }>({ repos: {} });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const old = useMemo(() => (multi ? c.card.projects.map((p) => p.folder) : []), [c, multi]);
  const folderOf = (f: string) => renamed[f] ?? f;
  const folders = old.map(folderOf);
  const defaults = defaultRepos(name, folders, c.card.layout);
  const use = onGithub && github?.ready === true;
  const choice: GithubChoice | null = use
    ? {
        account: picked.account ?? github.accounts[0]!,
        visibility: picked.visibility ?? "private",
        root: picked.root ?? defaults.root,
        repos: Object.fromEntries(old.map((f) => [folderOf(f), picked.repos[f] ?? defaults.repos[folderOf(f)] ?? ""])),
      }
    : null;
  const badFolder = folders.find((f) => !SetupFolder.safeParse(f).success);
  const problem =
    badFolder !== undefined
      ? `"${badFolder}" can't be a folder name: use letters, digits, - _ .`
      : new Set(folders.map((f) => f.toLowerCase())).size !== folders.length
        ? "Two projects have the same folder."
        : choice && choiceProblem(choice, folders);
  return (
    <section className="card setup-card stack" aria-label="The setup">
      <div className="spread">
        <h2>The setup</h2>
        {(multi || use) && <button onClick={() => setEditing(!editing)}>{editing ? "Done" : "Edit names"}</button>}
      </div>
      <CardFacts
        c={c}
        folders={
          editing && multi ? (
            <div className="repo-names">
              {c.card.projects.map((p) => (
                <label key={p.folder}>
                  <span className="small muted">{p.name}</span>
                  <input type="text" value={folderOf(p.folder)} aria-label={`Folder for ${p.name}`} onChange={(e) => setRenamed({ ...renamed, [p.folder]: e.target.value })} />
                </label>
              ))}
            </div>
          ) : multi && Object.keys(renamed).length ? (
            <ul className="setup-projects">
              {c.card.projects.map((p) => (
                <li key={p.folder}>
                  <b>{folderOf(p.folder)}/</b> {p.role} <span className="muted">{p.stack || "stack to be decided"}</span>
                </li>
              ))}
            </ul>
          ) : undefined
        }
      />
      <label className="row">
        <input type="checkbox" checked={use} disabled={!github?.ready} onChange={(e) => setOnGithub(e.target.checked)} /> Create on GitHub
      </label>
      {!github && <p className="small muted">Asking GitHub…</p>}
      {github && !github.ready && <p className="small muted">{github.reason} The project can be published later.</p>}
      {choice &&
        (editing ? (
          <GithubFields
            value={choice}
            folders={folders}
            accounts={github!.accounts}
            onChange={(g) =>
              setPicked({
                account: g.account,
                visibility: g.visibility,
                ...(g.root !== defaults.root ? { root: g.root } : {}),
                // Only names that differ from the default stay as typed; the others keep following the folder.
                repos: Object.fromEntries(old.filter((f) => g.repos[folderOf(f)] !== defaults.repos[folderOf(f)]).map((f) => [f, g.repos[folderOf(f)] ?? ""])),
              })
            }
          />
        ) : (
          <p className="small">
            <b>{choice.account}</b>, {choice.visibility}: {[choice.root, ...folders.map((f) => choice.repos[f])].join(", ")}
          </p>
        ))}
      {github?.ready && !onGithub && <p className="small muted">The project stays on the hub's computer. You can publish it later from Hub → Projects.</p>}
      {(error ?? problem) && <div className="error">{error ?? problem}</div>}
      <div className="row">
        <button
          className="primary"
          disabled={busy || !github || problem !== null}
          onClick={async () => {
            setBusy(true);
            setError(null);
            const changed = Object.fromEntries(Object.entries(renamed).filter(([from, to]) => from !== to));
            const e = await api().confirmSetup(c.id, changed, choice);
            if (e) {
              setError(e);
              setBusy(false);
            }
          }}
        >
          Create the project
        </button>
        <span className="small muted">To change anything else, tell the lead.</span>
      </div>
    </section>
  );
}

function RetryFields({ value, progress, onChange }: { value: GithubChoice; progress: Progress; onChange: (g: GithubChoice) => void }) {
  const github = useGithub();
  return <GithubFields value={value} folders={progress.folders} accounts={github?.accounts ?? []} created={progress.created} onChange={onChange} />;
}

/** After the confirmation: the steps, what to do when one failed, and the docs at the end. */
function Creation({ card, progress, stuck, paused }: { card: ProjectCard; progress: Progress | null; stuck: boolean; paused: HubView["paused"] }) {
  const [edited, setEdited] = useState<GithubChoice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const failed = card.setup === "failed";
  const writing = card.setup === "writing-docs";
  const github = edited ?? progress?.github ?? null;
  const problem = failed && github ? choiceProblem(github, progress!.folders) : null;
  const retry = (g: GithubChoice | null) => void ask({ type: "hub.setup.retry", projectId: card.id, github: g }, setError);
  return (
    <div className="card stack">
      {!progress && <p className="muted">Starting…</p>}
      {progress && <Steps title={failed ? "A step failed" : writing ? "Created" : "Creating"} steps={[...progress.steps, { key: "docs", label: "Writing the docs", state: writing ? "running" : "waiting" }]} />}
      {failed && progress && (
        <>
          {github && <RetryFields value={github} progress={progress} onChange={setEdited} />}
          {problem && <div className="error">{problem}</div>}
          <div className="row">
            <button className="primary" disabled={problem !== null} onClick={() => retry(github)}>
              Retry
            </button>
            {github && progress.created.length === 0 && <button onClick={() => retry(null)}>Continue local only</button>}
          </div>
          {progress.created.length > 0 && <p className="small muted">On GitHub already: {progress.created.join(", ")}</p>}
        </>
      )}
      {!failed && <p className="small muted">{writing ? "The lead fills in the docs from your conversation; the project then opens by itself." : "You can close the app; this goes on."}</p>}
      {writing && stuck && (
        <div className="notice warn">
          {paused ? `The lead is paused until ${new Date(paused.until).toLocaleString()}: ${paused.reason}` : "The lead is taking long."} You can open the project now; the lead finishes the docs later.
          <div className="row" style={{ marginTop: 8 }}>
            <button onClick={() => void ask({ type: "hub.setup.open", projectId: card.id }, setError)}>Open anyway</button>
          </div>
        </div>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}
