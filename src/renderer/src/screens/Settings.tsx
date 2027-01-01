// Settings (client 0004 decision 8): the open project's folder (open, move) and the checks of
// what its codebase needs (decision 12, rerun here); the theme, start with Windows, and signing
// out of the hub (client 0006).
import { useState } from "react";
import type { Snapshot } from "../../../shared/api";
import { api } from "../api";
import { PhoneCard, ThisPhoneCard } from "./Devices";

export function SettingsPage({ snap }: { snap: Snapshot }) {
  const [moveError, setMoveError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const s = snap.session;
  const local = snap.copy.state === "local";
  const project = snap.hub?.current ? (snap.hub.projects.find((p) => p.id === snap.hub!.current)?.name ?? snap.hub.current) : null;
  if (snap.platform === "phone")
    return (
      <div className="stack">
        <ThisPhoneCard snap={snap} />
        <div className="card stack">
          <h2>Look</h2>
          <div className="row" role="radiogroup" aria-label="Theme">
            {(["system", "light", "dark"] as const).map((t) => (
              <label key={t} className="row">
                <input type="radio" name="theme" checked={snap.settings.theme === t} onChange={() => void api().setSettings({ theme: t })} />
                {t === "system" ? "Follow the phone" : t === "light" ? "Light" : "Dark"}
              </label>
            ))}
          </div>
          <p className="muted small">Version {snap.appVersion}: updates itself when you open it.</p>
        </div>
      </div>
    );
  return (
    <div className="stack">
      <h1 className="page-title">Settings</h1>

      {snap.hub?.person && <PhoneCard hub={snap.hub} />}

      {s && (
      <>
      <div className="card stack">
        <h2>{local ? "The codebase" : "Your copy of the project"}</h2>
        <p>
          <code>{snap.folder ?? "not picked yet"}</code>
        </p>
        {local && <p className="muted small">This is the hub's computer, so Huddle uses {project}'s codebase itself: commands run there, after any build in progress.</p>}
        <div className="row">
          <button onClick={() => void api().openFolder()}>Open folder</button>
          {!local && (
            <button
              onClick={async () => {
                const picked = await api().pickFolder(snap.folder ?? "");
                if (!picked) return;
                setMoveError(await api().moveFolder(picked));
              }}
            >
              Move…
            </button>
          )}
        </div>
        {!local && (
          <p className="muted small">
            Pick a place: Huddle gets a fresh copy of {project} into a {s.codebase ?? "project"} folder there at once and uses it from then on; new projects go there
            too. The old folder stays as it is; delete it yourself when you no longer need it.
          </p>
        )}
        {moveError && <div className="error">{moveError}</div>}
      </div>

      <div className="card stack">
        <h2>Checks</h2>
        <p className="muted">What {s.codebase ?? "the project"}'s commands need on this machine (from its huddle.json).</p>
        {snap.checks === null ? (
          <p className="muted">Not checked yet.</p>
        ) : snap.checks.length === 0 ? (
          <p>Nothing to check: the project doesn't ask for anything.</p>
        ) : (
          snap.checks.map((c) => (
            <div key={c.tool} className="check">
              <span>{c.ok ? "✅" : "❌"}</span>
              <div>
                <b>
                  {c.tool} {c.need}
                </b>{" "}
                <span className="muted">{c.detail}</span>
                {c.hint && <div className="small">{c.hint}</div>}
              </div>
            </div>
          ))
        )}
        <div className="row">
          <button
            disabled={checking}
            onClick={async () => {
              setChecking(true);
              await api().runChecks();
              setChecking(false);
            }}
          >
            {checking ? "Checking…" : "Check again"}
          </button>
        </div>
      </div>
      </>
      )}

      <div className="card stack">
        <h2>Huddle</h2>
        <div className="row" role="radiogroup" aria-label="Theme">
          <b>Theme</b>
          {(["system", "light", "dark"] as const).map((t) => (
            <label key={t} className="row">
              <input type="radio" name="theme" checked={snap.settings.theme === t} onChange={() => void api().setSettings({ theme: t })} />
              {t === "system" ? "Follow Windows" : t === "light" ? "Light" : "Dark"}
            </label>
          ))}
        </div>
        <label className="row">
          <input type="checkbox" checked={snap.settings.startWithWindows} onChange={(e) => void api().setSettings({ startWithWindows: e.target.checked })} /> Start with Windows (in the tray)
        </label>
        <p className="muted small">Closing the window keeps Huddle connected in the tray; quit from the tray icon's menu.</p>
        <p className="muted small">
          Version {snap.appVersion}
          {(snap.hub?.newApp ?? s?.update.version) ? ` · ${snap.hub?.newApp ?? s?.update.version} available` : ""}
        </p>
      </div>

      <div className="card stack">
        <h2>Sign out of the hub</h2>
        <p className="muted">
          Signs this computer out of {snap.hub?.address.replace(/^ws:\/\/|\/ws$/g, "")}. The projects' folders stay on disk as they are. You need a new invite to come back.
        </p>
        <div>
          <button
            className="danger"
            onClick={() => {
              if (confirm("Sign out of the hub? You'll need a new invite to come back.")) void api().leaveHost();
            }}
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
