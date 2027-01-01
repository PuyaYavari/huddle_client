// First start (client 0004 decisions 7, 16): the host and invite code (or the pasted invite
// message), then join. After the host's welcome, FolderStep asks where the copy of the project
// goes: a place, in which Huddle makes <place>\<project> and gets the code at once. On the
// host's own computer there's no folder step: the codebase itself is used (decision 18). The
// checks run after joining, when the host has said what its commands need; see Settings → Checks.
import { useEffect, useState } from "react";
import type { Snapshot } from "../../../shared/api";
import { api } from "../api";

export function Setup({ snap }: { snap: Snapshot }) {
  const [paste, setPaste] = useState("");
  const [host, setHost] = useState("");
  const [code, setCode] = useState("");
  const [joining, setJoining] = useState(false);

  // A failed join (bad code, bad address) comes back here with the reason.
  useEffect(() => {
    if (snap.setupError) setJoining(false);
  }, [snap.setupError]);

  useEffect(() => {
    if (!paste.trim()) return;
    void api()
      .parseInvite(paste)
      .then((r) => {
        if (r) {
          setHost(r.host);
          setCode(r.code);
        }
      });
  }, [paste]);

  return (
    <div className="setup">
      <h1>Welcome to Huddle</h1>
      <p className="muted">Huddle connects you to your team's host: you answer the questions it asks, run the commands it needs, and recommend changes.</p>
      {snap.setupError && <div className="error">{snap.setupError}</div>}

      <div className="card stack">
        <h2>Your invite</h2>
        <p>Paste the invite message you were sent:</p>
        <textarea placeholder={"Join Huddle: …\nHost: … · Code: XXXX-XXXX"} value={paste} onChange={(e) => setPaste(e.target.value)} />
        <p className="muted small">Or type them:</p>
        <div className="row" style={{ flexWrap: "nowrap" }}>
          <input type="text" placeholder="Host (Tailscale name or IP)" value={host} onChange={(e) => setHost(e.target.value.trim())} />
          <input type="text" style={{ maxWidth: 160 }} placeholder="Code" value={code} onChange={(e) => setCode(e.target.value.trim().toUpperCase())} />
        </div>
        <p className="muted small">You need Tailscale running and access to the host's machine first.</p>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button
            className="primary"
            disabled={!host || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code) || joining}
            onClick={() => {
              setJoining(true);
              void api().join({ host, code });
            }}
          >
            {joining ? "Joining…" : "Join"}
          </button>
        </div>
      </div>
      <p className="muted small" style={{ marginTop: 16 }}>
        Huddle {snap.appVersion}
      </p>
    </div>
  );
}

/** Where the copy goes (decision 16): pick a place; the project gets its own folder in it, and the code comes at once. */
export function FolderStep({ snap }: { snap: Snapshot }) {
  const codebase = snap.session?.codebase ?? "the project";
  const [place, setPlace] = useState("");
  const [check, setCheck] = useState<{ folder: string; error: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api().defaultPlace().then(setPlace);
  }, []);

  useEffect(() => {
    if (!place) return;
    const t = setTimeout(() => void api().checkPlace(place).then(setCheck), 250);
    return () => clearTimeout(t);
  }, [place]);

  return (
    <div className="setup">
      <h1>Where should your copy of {codebase} go?</h1>
      <p className="muted">
        Huddle keeps your own copy of the project, fetched from the hub. You read the docs, run things and try changes in it; you send changes from the app, so the copy
        doesn't commit or push. Other projects you open later go in the same place, each in its own folder.
      </p>
      <div className="card stack">
        <div className="row" style={{ flexWrap: "nowrap" }}>
          <input type="text" aria-label="Place" value={place} onChange={(e) => setPlace(e.target.value)} />
          <button
            onClick={async () => {
              const picked = await api().pickFolder(place);
              if (picked) setPlace(picked);
            }}
          >
            Browse…
          </button>
        </div>
        {check && !check.error && (
          <p className="small">
            The code goes into <code>{check.folder}</code>
          </p>
        )}
        {(error ?? check?.error) && <div className="error">{error ?? check?.error}</div>}
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button
            className="primary"
            disabled={!place || !check || !!check.error || busy}
            onClick={async () => {
              setBusy(true);
              const e = await api().chooseFolder(place);
              setError(e);
              setBusy(false);
            }}
          >
            {busy ? "Starting…" : "Get the code"}
          </button>
        </div>
      </div>
    </div>
  );
}
