// The app's window (client 0004, client 0006): setup until signed in to a hub, then the shell
// with the project switcher on top of the sidebar (client 0006 decision 1), the picker when no
// project is open, "Starting X…" while its host wakes up (decision 2), the project's sections
// (Questions, Commands, Changes, Messages, Progress, Planning, Owner), the Hub section for the
// hub owner, banners for what's waiting, and a status bar (client 0004 decision 12). Settings is
// a page opened from the status bar (decision 8). On a phone (client 0007) the same screens sit
// behind a menu drawer, without Commands and Changes (they need the PC), with the lock before
// anything shows and "Waiting for your PC" on top of Questions.
import { useEffect, useRef, useState } from "react";
import type { HubState, Snapshot } from "../../shared/api";
import { api, useSnapshot } from "./api";
import { AgentsLine, AgentsPanel } from "./screens/Agents";
import { Changes } from "./screens/Changes";
import { InUseElsewhere, PcWaitedBanner, WaitingForPcCard } from "./screens/Devices";
import { Commands } from "./screens/Commands";
import { Hub, type HubTab } from "./screens/Hub";
import { Messages } from "./screens/Messages";
import { Owner } from "./screens/Owner";
import { Planning } from "./screens/Planning";
import { Picker, Starting, Switcher } from "./screens/Projects";
import { Progress } from "./screens/Progress";
import { Questions } from "./screens/Questions";
import { SettingsPage } from "./screens/Settings";
import { FolderStep, Setup } from "./screens/Setup";
import { SetupScreen } from "./screens/StartProject";

export type Section = "questions" | "commands" | "changes" | "messages" | "progress" | "planning" | "owner" | "settings" | "hub" | "projects";

const PROJECT_SECTIONS: Section[] = ["questions", "commands", "changes", "messages", "progress", "planning", "owner"];

/** The phone remembers the section you chose, so a reload or a reconnect brings you back to it. */
const SAVED_SECTION = "huddle.section";
const savedSection = (): Section | null => {
  try {
    return sessionStorage.getItem(SAVED_SECTION) as Section | null;
  } catch {
    return null;
  }
};

export function App() {
  const snap = useSnapshot();
  if (!snap) return <div className="empty">Starting…</div>;
  // The lock on a phone that was open covers the app without closing it, so the page you were on
  // is still there after the fingerprint (client 0007 decision 6).
  if (snap.phone && snap.phone.lock !== "open") {
    if (snap.phone.lock === "locked" && snap.hub && snap.phase !== "setup")
      return (
        <>
          <div className="locked-app" aria-hidden inert>
            <Shell snap={snap} />
          </div>
          <PhoneGate snap={snap} overlay />
        </>
      );
    return <PhoneGate snap={snap} />;
  }
  // The phone before the hub answers (client 0007): connecting, or why it can't (often Tailscale).
  if (snap.phone && snap.hub && !snap.hub.person && (snap.hub.connection === "connecting" || snap.hub.connection === "offline")) return <PhoneConnecting hub={snap.hub} />;
  if (snap.mustUpdate || snap.session?.update.required) return <UpdateRequired snap={snap} />;
  if (snap.hub?.elsewhere) return <InUseElsewhere snap={snap} />;
  if (snap.phase === "setup") return <Setup snap={snap} />;
  if (snap.phase === "folder") return <FolderStep snap={snap} />;
  return <Shell snap={snap} />;
}

function Shell({ snap }: { snap: Snapshot }) {
  const hub = snap.hub!;
  const s = snap.session;
  const phone = snap.platform === "phone";
  const [section, setSection] = useState<Section>(() => {
    const saved = phone ? savedSection() : null;
    if (saved && (s || !PROJECT_SECTIONS.includes(saved))) return saved;
    return s ? "questions" : "projects";
  });
  // Progress's "Discuss" opens the feature's conversation itself, not the Planning list (phone).
  const [planDetail, setPlanDetail] = useState(false);
  const asking = s?.commands.filter((c) => c.phase === "asking") ?? [];
  const running = s?.commands.some((c) => c.phase === "preparing" || c.phase === "running" || c.phase === "sending") ?? false;
  const isOwner = s?.me?.role === "owner";
  const hubOwner = hub.person?.hubOwner === true;
  /** A project still being set up shows only its setup, whatever section is open (client 0009 decision 2). */
  const card = hub.projects.find((p) => p.id === hub.current);
  const settingUp = card?.setup !== undefined;
  const [drawer, setDrawer] = useState(false);
  const [hubTab, setHubTab] = useState<HubTab>("projects");
  const [ready, setReady] = useState<{ id: string; name: string } | null>(null);
  // The open project's setup ended while the app watched: say so once, with the next step.
  const wasSettingUp = useRef<string | null>(null);
  useEffect(() => {
    if (card && !settingUp && wasSettingUp.current === card.id) setReady({ id: card.id, name: card.name });
    wasSettingUp.current = card && settingUp ? card.id : null;
  }, [card?.id, settingUp]);
  /** The agents panel: closed (null), or open, optionally about one feature (client 0008). */
  const [agentsOpen, setAgentsOpen] = useState<{ feature?: string } | null>(null);
  const go = (to: Section) => {
    setSection(to);
    setDrawer(false);
    setPlanDetail(false);
    if (phone)
      try {
        sessionStorage.setItem(SAVED_SECTION, to);
      } catch {
        /* private mode: nothing to remember */
      }
  };

  // Opening or closing a project moves to its first section or back to the picker.
  useEffect(() => {
    if (snap.phase === "picker" && PROJECT_SECTIONS.includes(section)) setSection("projects");
    if (snap.phase === "client" && section === "projects" && !settingUp) {
      const saved = phone ? savedSection() : null;
      setSection(saved && PROJECT_SECTIONS.includes(saved) && (saved !== "owner" || isOwner) ? saved : "questions");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.phase, hub.current, settingUp]);

  // A command waiting for approval brings the Commands section to the front (client 0004 decision 12).
  const firstAsking = asking[0]?.msg.commandId;
  useEffect(() => {
    if (firstAsking !== undefined) setSection("commands");
  }, [firstAsking]);

  const nav: { id: Section; label: string; count?: number; warn?: boolean }[] = settingUp
    ? [{ id: "projects", label: "Setup" }]
    : s
    ? [
        { id: "questions", label: "Questions", count: (s.batch ? s.batch.questions.length : s.waiting.count) + s.collisions.length, warn: s.collisions.length > 0 },
        ...(phone
          ? []
          : [
              { id: "commands" as Section, label: "Commands", count: asking.length || (running ? 1 : 0), warn: asking.length > 0 },
              { id: "changes" as Section, label: "Changes" },
            ]),
        { id: "messages", label: "Messages" },
        { id: "progress", label: "Progress" },
        { id: "planning", label: "Planning", count: isOwner ? Object.values(s.planning.unread).reduce((a, b) => a + b, 0) : 0 },
        ...(isOwner ? [{ id: "owner" as Section, label: "Owner", count: s.approvals.length, warn: s.approvals.length > 0 }] : []),
      ]
    : [{ id: "projects", label: "Projects" }];
  if (hubOwner) nav.push({ id: "hub", label: "Hub" });
  if (phone) nav.push({ id: "settings", label: "Settings" });
  const pcWaiting = s?.status?.waitingForPc ?? [];
  const navCount = nav.reduce((n, x) => n + (x.warn ? (x.count ?? 0) : 0), 0) + (phone ? pcWaiting.length : 0);
  const inProject = PROJECT_SECTIONS.includes(section) || section === "projects";
  const shown: Section = settingUp && inProject ? "projects" : section;
  const title = nav.find((n) => n.id === shown)?.label ?? "Huddle";
  const openProject = (id: string) => {
    go("projects");
    void api().openProject(id);
  };
  return (
    <div className={`shell ${phone ? "phone" : ""} ${drawer ? "drawer-open" : ""}`}>
      {phone && (
        <header className="topbar">
          <button className="menu-button" aria-label="Menu" aria-expanded={drawer} onClick={() => setDrawer(!drawer)}>
            ☰{navCount ? <span className="badge warn">{navCount}</span> : null}
          </button>
          <span className="topbar-title">{title}</span>
        </header>
      )}
      {phone && s && (s.status?.agents?.length ?? 0) > 0 && (
        <div className="agents-bar">
          <AgentsLine s={s} open={() => setAgentsOpen({})} />
        </div>
      )}
      <div className="banners">
        {ready && ready.id === hub.current && (
          <div className="banner info" role="status">
            <div className="grow">
              <b>{ready.name} is ready.</b> The lead asks about its first feature in Planning.
            </div>
            <button
              onClick={() => {
                setHubTab("access");
                go("hub");
                setReady(null);
              }}
            >
              Invite people
            </button>
            <button onClick={() => setReady(null)}>Close</button>
          </div>
        )}
        {s && !settingUp && <Banners snap={snap} go={go} />}
        {!phone && s && <PcWaitedBanner items={pcWaiting} go={go} />}
        {phone && hub.connection === "offline" && (
          <div className="banner" role="status">
            <div className="grow">{unreachable(hub)}</div>
          </div>
        )}
        {phone && snap.phone?.notifications === "default" && (
          // Right after pairing (client 0007 decision 7): browsers ask only after a tap, so a banner until answered.
          <div className="banner info">
            <div className="grow">Huddle can tell you when questions wait for you or something needs your PC.</div>
            <button className="primary" onClick={() => void api().enableNotifications?.()}>
              Turn on notifications
            </button>
          </div>
        )}
        {!phone && (hub.newApp ?? s?.update.version) && <UpdateBanner snap={snap} />}
      </div>
      {phone && drawer && <div className="scrim" onClick={() => setDrawer(false)} />}
      <nav className="sidebar" aria-label="Sections">
        <Switcher hub={hub} current={hub.current} />
        {nav.map((n) => (
          <button key={n.id} className={`nav ${shown === n.id ? "active" : ""} ${n.id === "hub" ? "nav-hub" : ""}`} onClick={() => {
            if (n.id === "hub") setHubTab("projects");
            go(n.id);
          }}>
            {n.label}
            {n.id === "questions" && phone && pcWaiting.length ? <span className="badge" title="Waiting for your PC">{pcWaiting.length} PC</span> : null}
            {n.count ? <span className={`badge ${n.warn ? "warn" : ""}`}>{n.count}</span> : null}
          </button>
        ))}
      </nav>
      <main className={`content ${(section === "planning" && s && !settingUp) || (settingUp && inProject) ? "fill" : ""}`}>
        {section === "hub" && hubOwner && <Hub key={hubTab} hub={hub} startTab={hubTab} openProject={openProject} />}
        {section === "settings" && <SettingsPage snap={snap} />}
        {inProject && snap.phase === "picker" && <Picker hub={hub} openHub={hubOwner ? () => setSection("hub") : undefined} />}
        {inProject && settingUp && <SetupScreen key={card!.id} snap={snap} card={card!} />}
        {inProject && !settingUp && snap.phase === "starting" && <Starting snap={snap} />}
        {s && !settingUp && (
          <>
            {section === "questions" && (
              <>
                {phone && <WaitingForPcCard items={pcWaiting} />}
                <Questions s={s} />
              </>
            )}
            {section === "commands" && !phone && <Commands s={s} />}
            {section === "changes" && !phone && <Changes s={s} folder={snap.folder} local={snap.copy.state === "local"} />}
            {section === "messages" && <Messages s={s} />}
            {section === "progress" && (
              <Progress
                s={s}
                openAgents={(feature) => setAgentsOpen({ feature })}
                discuss={(key) => {
                  setSection("planning");
                  setPlanDetail(true);
                  void api().startTopic({ feature: key });
                }}
              />
            )}
            {section === "planning" && <Planning s={s} phone={phone} startInDetail={planDetail} />}
            {section === "owner" && isOwner && <Owner s={s} />}
          </>
        )}
      </main>
      {!phone && <StatusBar snap={snap} openSettings={() => setSection("settings")} openAgents={() => setAgentsOpen({})} />}
      {s && agentsOpen && <AgentsPanel s={s} feature={agentsOpen.feature} close={() => setAgentsOpen(null)} />}
    </div>
  );
}

/** The phone before anything shows (client 0007 decisions 3, 6): the fingerprint, pairing, or how to pair. */
function PhoneGate({ snap, overlay = false }: { snap: Snapshot; overlay?: boolean }) {
  const p = snap.phone!;
  return (
    <div className={`phone-gate ${overlay ? "overlay" : ""}`}>
      <h1>Huddle</h1>
      {p.lock === "locked" && (
        <>
          <p className="muted">Unlock with your fingerprint or screen lock.</p>
          <button className="primary unlock" onClick={() => void api().unlock?.()}>
            Unlock
          </button>
        </>
      )}
      {p.lock === "pairing" && (
        <>
          <p className="muted">Pairing this phone…</p>
          <div className="progress-line" aria-label="Pairing" />
        </>
      )}
      {p.lock === "unpaired" && (
        <>
          <p>To use Huddle here, pair this phone from Huddle on your PC:</p>
          <ol>
            <li>On your PC, open Settings → Phone → Add a phone.</li>
            <li>Scan the QR code with this phone's camera.</li>
          </ol>
          <p className="muted small">It's only needed once; after that, open Huddle from your home screen.</p>
        </>
      )}
      {p.error && <div className="error">{p.error}</div>}
    </div>
  );
}

/** Why the phone can't reach the hub, in words: most often Tailscale isn't connected on it (yet). */
function unreachable(hub: HubState): string {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return "This phone is offline.";
  const host = hub.address.replace(/^wss?:\/\/|\/ws$/g, "");
  return `Can't reach the hub at ${host}. Check that Tailscale is connected on this phone; Huddle keeps trying${hub.retryInMs ? ` (again in ${Math.round(hub.retryInMs / 1000)} s)` : ""}.`;
}

function PhoneConnecting({ hub }: { hub: HubState }) {
  return (
    <div className="phone-gate">
      <h1>Huddle</h1>
      {hub.connection === "offline" ? (
        <>
          <p role="status">{unreachable(hub)}</p>
          <button className="primary unlock" onClick={() => location.reload()}>
            Try now
          </button>
        </>
      ) : (
        <>
          <p className="muted">Connecting to the hub…</p>
          <div className="progress-line" aria-label="Connecting" />
        </>
      )}
    </div>
  );
}

function Banners({ snap, go }: { snap: Snapshot; go: (s: Section) => void }) {
  const s = snap.session!;
  const out: React.ReactNode[] = [];
  if (s.connection === "refused")
    out.push(
      <div className="banner" key="refused">
        <div className="grow">
          <b>The project's host closed the connection.</b> {s.refusedMessage}
        </div>
        <button onClick={() => void api().showPicker()}>All projects</button>
      </div>,
    );
  if (s.connection === "offline")
    out.push(
      <div className="banner" key="offline">
        <div className="grow">
          <b>The project is offline.</b> Retrying{s.retryInMs ? ` in ${Math.round(s.retryInMs / 1000)} s` : ""}; work waits until it's back.
        </div>
      </div>,
    );
  if (snap.copy.state === "cloning")
    out.push(
      <div className="banner info" key="copy">
        <div className="grow">
          <b>Getting the code</b> into <code>{snap.folder}</code>: {snap.copy.stage}
          {snap.copy.percent !== undefined ? ` ${snap.copy.percent}%` : "…"}
        </div>
      </div>,
    );
  if (snap.copy.state === "error")
    out.push(
      <div className="banner" key="copy">
        <div className="grow">
          <b>Couldn't get the code.</b> {snap.copy.error}
        </div>
        <button onClick={() => void api().retryCopy()}>Try again</button>
      </div>,
    );
  for (const a of s.approvals)
    out.push(
      <div className="banner" key={`a${a.approvalId}`}>
        <div className="grow">
          <b>The {a.requestedBy} asks to:</b> {a.what}
        </div>
        <button onClick={() => go("owner")}>Review</button>
      </div>,
    );
  for (const c of s.commands.filter((c) => c.phase === "asking"))
    out.push(
      <div className="banner" key={`c${c.msg.commandId}`}>
        <div className="grow">
          <b>The host wants to run {c.msg.name ? `"${c.msg.name}"` : "a command"}</b> on your machine.
        </div>
        <button onClick={() => go("commands")}>Review</button>
      </div>,
    );
  if (s.collisions.length)
    out.push(
      <div className="banner" key="collisions">
        <div className="grow">
          <b>{s.collisions.length === 1 ? "An answer collides" : `${s.collisions.length} answers collide`}</b> with someone else's.
        </div>
        <button onClick={() => go("questions")}>Settle</button>
      </div>,
    );
  return <>{out}</>;
}

function UpdateBanner({ snap }: { snap: Snapshot }) {
  const u = snap.update;
  const version = snap.hub?.newApp ?? snap.session?.update.version;
  return (
    <div className="banner info">
      <div className="grow">
        {u.state === "downloading" ? (
          <>Downloading Huddle {version}… {u.percent ?? 0}%</>
        ) : u.state === "ready" ? (
          <>Huddle {version} is ready.</>
        ) : u.state === "error" ? (
          <>The update failed: {u.error}</>
        ) : (
          <>Huddle {version} is available (you have {snap.appVersion}).</>
        )}
      </div>
      {u.state === "ready" ? (
        <button className="primary" onClick={() => void api().installUpdate()}>
          Restart to update
        </button>
      ) : u.state !== "downloading" ? (
        <button className="primary" onClick={() => void api().downloadUpdate()}>
          Update and restart
        </button>
      ) : null}
    </div>
  );
}

function UpdateRequired({ snap }: { snap: Snapshot }) {
  const u = snap.update;
  return (
    <div className="setup">
      <h1>Huddle needs an update</h1>
      <p>The hub runs a newer Huddle that this app can't talk to. Update to continue; your answers in progress are kept.</p>
      {u.state === "error" && <div className="error">{u.error}</div>}
      <div className="row" style={{ marginTop: 14 }}>
        {u.state === "ready" ? (
          <button className="primary" onClick={() => void api().installUpdate()}>
            Restart to update
          </button>
        ) : (
          <button className="primary" disabled={u.state === "downloading"} onClick={() => void api().downloadUpdate()}>
            {u.state === "downloading" ? `Downloading… ${u.percent ?? 0}%` : "Update"}
          </button>
        )}
      </div>
    </div>
  );
}

function StatusBar({ snap, openSettings, openAgents }: { snap: Snapshot; openSettings: () => void; openAgents: () => void }) {
  const s = snap.session;
  const hub = snap.hub;
  const where = hub?.address.replace(/^ws:\/\/|\/ws$/g, "") ?? "";
  const project = hub?.current ? (hub.projects.find((p) => p.id === hub.current)?.name ?? hub.current) : null;
  const creating = hub?.projects.find((p) => p.id === hub.current)?.setup;
  const state = creating === "creating" || creating === "failed"
    ? { dot: "warn", text: creating === "failed" ? `Creating ${project} stopped` : `Creating ${project}…` }
    : s
    ? s.connection === "connected"
      ? s.status?.state === "paused"
        ? { dot: "warn", text: `${project} paused${s.status.reason ? `: ${s.status.reason}` : ""}` }
        : s.status?.state === "stopping"
          ? { dot: "warn", text: `${project} is stopping${s.status.reason ? `: ${s.status.reason}` : ""}` }
          : { dot: "ok", text: `${project} on ${where}` }
      : s.connection === "connecting"
        ? { dot: "warn", text: `Connecting to ${project}…` }
        : s.connection === "offline"
          ? { dot: "bad", text: `${project} offline` }
          : { dot: "bad", text: "Refused" }
    : hub?.connection === "connected"
      ? { dot: "ok", text: `Signed in to ${where}` }
      : hub?.connection === "offline"
        ? { dot: "bad", text: "Hub offline" }
        : hub?.connection === "refused"
          ? { dot: "bad", text: "Signed out here" }
          : { dot: "warn", text: `Connecting to ${where}…` };
  const failed = snap.checks?.filter((c) => !c.ok) ?? [];
  return (
    <footer className="statusbar">
      <span>
        <span className={`dot ${state.dot}`} />
        {state.text}
      </span>
      {s?.connection === "connected" && <AgentsLine s={s} open={openAgents} />}
      {s?.status && <span>Online: {s.status.online.map((d) => d.name).join(", ") || "nobody"}</span>}
      {s?.me ? (
        <span>
          You: {s.me.name} ({s.me.role})
        </span>
      ) : hub?.person ? (
        <span>
          You: {hub.person.name}
          {hub.person.hubOwner ? " (hub owner)" : ""}
        </span>
      ) : null}
      <span className="grow" />
      {failed.length > 0 && (
        <button className="link small" onClick={openSettings} title={failed.map((f) => f.detail).join("\n")}>
          ⚠ {failed.length} check{failed.length > 1 ? "s" : ""} failed
        </button>
      )}
      <button className="link small" onClick={openSettings}>
        Settings
      </button>
      <span>v{snap.appVersion}</span>
    </footer>
  );
}
