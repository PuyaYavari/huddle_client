// The app's window (client 0004): setup until a host is joined, then the shell with a sidebar
// (Questions, Commands, Changes, Messages, Progress, Planning, Owner), banners for what's waiting, and a status bar
// (decision 12). Settings is a page opened from the status bar (decision 8).
import { useEffect, useState } from "react";
import type { Snapshot } from "../../shared/api";
import { api, useSnapshot } from "./api";
import { Changes } from "./screens/Changes";
import { Commands } from "./screens/Commands";
import { Messages } from "./screens/Messages";
import { Owner } from "./screens/Owner";
import { Planning } from "./screens/Planning";
import { Progress } from "./screens/Progress";
import { Questions } from "./screens/Questions";
import { SettingsPage } from "./screens/Settings";
import { FolderStep, Setup } from "./screens/Setup";

export type Section = "questions" | "commands" | "changes" | "messages" | "progress" | "planning" | "owner" | "settings";

export function App() {
  const snap = useSnapshot();
  if (!snap) return <div className="empty">Starting…</div>;
  if (snap.phase === "setup") return <Setup snap={snap} />;
  if (snap.phase === "folder") return <FolderStep snap={snap} />;
  return <Shell snap={snap} />;
}

function Shell({ snap }: { snap: Snapshot }) {
  const s = snap.session!;
  const [section, setSection] = useState<Section>("questions");
  const asking = s.commands.filter((c) => c.phase === "asking");
  const running = s.commands.some((c) => c.phase === "preparing" || c.phase === "running" || c.phase === "sending");
  const isOwner = s.me?.role === "owner";

  // A command waiting for approval brings the Commands section to the front (decision 12).
  const firstAsking = asking[0]?.msg.commandId;
  useEffect(() => {
    if (firstAsking !== undefined) setSection("commands");
  }, [firstAsking]);

  if (s.update.required) return <UpdateRequired snap={snap} />;

  const nav: { id: Section; label: string; count?: number; warn?: boolean }[] = [
    { id: "questions", label: "Questions", count: (s.batch ? s.batch.questions.length : s.waiting.count) + s.collisions.length, warn: s.collisions.length > 0 },
    { id: "commands", label: "Commands", count: asking.length || (running ? 1 : 0), warn: asking.length > 0 },
    { id: "changes", label: "Changes" },
    { id: "messages", label: "Messages" },
    { id: "progress", label: "Progress" },
    { id: "planning", label: "Planning", count: isOwner ? Object.values(s.planning.unread).reduce((a, b) => a + b, 0) : 0 },
    ...(isOwner ? [{ id: "owner" as Section, label: "Owner", count: s.approvals.length, warn: s.approvals.length > 0 }] : []),
  ];

  return (
    <div className="shell">
      <div className="banners">
        <Banners snap={snap} go={setSection} />
      </div>
      <nav className="sidebar" aria-label="Sections">
        <div className="brand">
          Huddle<span>{s.codebase ?? "…"}</span>
        </div>
        {nav.map((n) => (
          <button key={n.id} className={`nav ${section === n.id ? "active" : ""}`} onClick={() => setSection(n.id)}>
            {n.label}
            {n.count ? <span className={`badge ${n.warn ? "warn" : ""}`}>{n.count}</span> : null}
          </button>
        ))}
      </nav>
      <main className={`content ${section === "planning" ? "fill" : ""}`}>
        {section === "questions" && <Questions s={s} />}
        {section === "commands" && <Commands s={s} />}
        {section === "changes" && <Changes s={s} folder={snap.folder} local={snap.copy.state === "local"} />}
        {section === "messages" && <Messages s={s} />}
        {section === "progress" && (
          <Progress
            s={s}
            discuss={(key) => {
              setSection("planning");
              void api().startTopic({ feature: key });
            }}
          />
        )}
        {section === "planning" && <Planning s={s} />}
        {section === "owner" && isOwner && <Owner s={s} host={snap.host} />}
        {section === "settings" && <SettingsPage snap={snap} />}
      </main>
      <StatusBar snap={snap} openSettings={() => setSection("settings")} />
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
          <b>The host refused the connection.</b> {s.refusedMessage}
        </div>
        <button onClick={() => void api().leaveHost()}>Join again</button>
      </div>,
    );
  if (s.connection === "offline")
    out.push(
      <div className="banner" key="offline">
        <div className="grow">
          <b>The host is offline.</b> Retrying{s.retryInMs ? ` in ${Math.round(s.retryInMs / 1000)} s` : ""}; work waits until it's back.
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
  if (s.update.version) out.push(<UpdateBanner key="update" snap={snap} />);
  return <>{out}</>;
}

function UpdateBanner({ snap }: { snap: Snapshot }) {
  const u = snap.update;
  const version = snap.session!.update.version;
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
      <p>This host runs a newer Huddle that this app can't talk to. Update to continue; your answers in progress are kept.</p>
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

function StatusBar({ snap, openSettings }: { snap: Snapshot; openSettings: () => void }) {
  const s = snap.session!;
  const host = snap.host?.replace(/^ws:\/\/|\/ws$/g, "") ?? "";
  const state =
    s.connection === "connected"
      ? s.status?.state === "paused"
        ? { dot: "warn", text: `Host paused${s.status.reason ? `: ${s.status.reason}` : ""}` }
        : { dot: "ok", text: `Connected to ${host}` }
      : s.connection === "connecting"
        ? { dot: "warn", text: `Connecting to ${host}…` }
        : s.connection === "offline"
          ? { dot: "bad", text: "Host offline" }
          : { dot: "bad", text: "Refused" };
  const failed = snap.checks?.filter((c) => !c.ok) ?? [];
  return (
    <footer className="statusbar">
      <span>
        <span className={`dot ${state.dot}`} />
        {state.text}
      </span>
      {s.status && <span>Online: {s.status.online.map((d) => d.name).join(", ") || "nobody"}</span>}
      {s.me && (
        <span>
          You: {s.me.name} ({s.me.role})
        </span>
      )}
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
