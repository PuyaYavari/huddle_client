// First start (client 0004 decision 7): step 1 the host and invite code (or the pasted invite
// message), step 2 the folder for your copy of the project, then join. The checks (step 3) run
// after joining, when the host has said what its commands need; see Settings → Checks.
import { useEffect, useState } from "react";
import type { Snapshot } from "../../../shared/api";
import { api } from "../api";

export function Setup({ snap }: { snap: Snapshot }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [paste, setPaste] = useState("");
  const [host, setHost] = useState("");
  const [code, setCode] = useState("");
  const [folder, setFolder] = useState("");
  const [folderError, setFolderError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // A failed join (bad code, bad folder) comes back here with the reason.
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

  useEffect(() => {
    if (step === 2 && !folder) void api().defaultFolder(null).then(setFolder);
  }, [step, folder]);

  useEffect(() => {
    if (step !== 2 || !folder || !host) return;
    const t = setTimeout(() => void api().checkFolder(host, folder).then(setFolderError), 250);
    return () => clearTimeout(t);
  }, [step, folder, host]);

  return (
    <div className="setup">
      <h1>Welcome to Huddle</h1>
      <p className="muted">Huddle connects you to your team's host: you answer the questions it asks, run the commands it needs, and recommend changes.</p>
      {snap.setupError && <div className="error">{snap.setupError}</div>}

      {step === 1 && (
        <div className="card stack">
          <h2>1 · Your invite</h2>
          <p>Paste the invite message you were sent:</p>
          <textarea placeholder={"Join Huddle: …\nHost: … · Code: XXXX-XXXX"} value={paste} onChange={(e) => setPaste(e.target.value)} />
          <p className="muted small">Or type them:</p>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input type="text" placeholder="Host (Tailscale name or IP)" value={host} onChange={(e) => setHost(e.target.value.trim())} />
            <input type="text" style={{ maxWidth: 160 }} placeholder="Code" value={code} onChange={(e) => setCode(e.target.value.trim().toUpperCase())} />
          </div>
          <p className="muted small">You need Tailscale running and access to the host's machine first.</p>
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button className="primary" disabled={!host || !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)} onClick={() => setStep(2)}>
              Next
            </button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="card stack">
          <h2>2 · Where your copy of the project goes</h2>
          <p>Huddle keeps your own copy of the project here, fetched from the host. You read the docs, run things and try changes in it. Pick a new or empty folder.</p>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <input type="text" value={folder} onChange={(e) => setFolder(e.target.value)} />
            <button
              onClick={async () => {
                const picked = await api().pickFolder(folder);
                if (picked) setFolder(picked);
              }}
            >
              Browse…
            </button>
          </div>
          {folderError && <div className="error">{folderError}</div>}
          <div className="spread">
            <button onClick={() => setStep(1)}>Back</button>
            <button
              className="primary"
              disabled={!folder || !!folderError || joining}
              onClick={() => {
                setJoining(true);
                void api().join({ host, code, folder });
              }}
            >
              {joining ? "Joining…" : "Join"}
            </button>
          </div>
        </div>
      )}
      <p className="muted small" style={{ marginTop: 16 }}>
        Huddle {snap.appVersion}
      </p>
    </div>
  );
}
