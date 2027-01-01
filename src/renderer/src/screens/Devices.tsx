// The PC and the phone (client 0007): "in use on your phone / PC" with "Use here" and what waits
// for the PC (decision 8), the phone's "Waiting for your PC" list at the top of Questions, the PC's
// banner "N things waited for your PC", Settings > Phone (QR, code, countdown, the paired phone
// with Remove), the phone's own settings (notifications, this phone), and the devices in Hub > Users.
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import type { DeviceInfo, WaitingForPc } from "@huddle/protocol";
import type { HubState, Snapshot } from "../../../shared/api";
import { api } from "../api";

const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

/** The whole window while the person's other device has the connection (hub 0002 decision 5). */
export function InUseElsewhere({ snap }: { snap: Snapshot }) {
  const hub = snap.hub!;
  const onPhone = hub.elsewhere === "phone";
  const waiting = hub.pcWaiting ?? [];
  const total = waiting.reduce((n, w) => n + w.count, 0);
  return (
    <div className="setup in-use" role="main">
      <h1>{onPhone ? "In use on your phone" : "In use on your PC"}</h1>
      <p className="muted">
        {onPhone
          ? "Huddle is connected on your phone. Questions, messages and planning go there; work that needs this PC waits for it."
          : "Huddle is connected on your PC. Tap Use here to continue on this phone."}
      </p>
      {onPhone && (
        <div className="card stack" aria-label="Waiting for this PC">
          {total === 0 ? (
            <p className="muted">Nothing waits for this PC right now.</p>
          ) : (
            <>
              <h2>
                {total} thing{total > 1 ? "s" : ""} wait{total === 1 ? "s" : ""} for this PC
              </h2>
              <ul>
                {waiting.map((w) => (
                  <li key={w.projectId}>
                    <b>{w.name}</b>: {w.count}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      <div className="row" style={{ marginTop: 14 }}>
        <button className="primary" onClick={() => void api().useHere()}>
          Use here
        </button>
      </div>
    </div>
  );
}

/** What the person's PC has to do (commands, questions that need the codebase): read-only on the phone. */
export function WaitingForPcCard({ items }: { items: WaitingForPc[] }) {
  if (!items.length) return null;
  return (
    <div className="card stack waiting-pc" aria-label="Waiting for your PC">
      <h2>Waiting for your PC ({items.length})</h2>
      <p className="muted small">These need the codebase or the game on your PC: they're done there when you open Huddle on it.</p>
      {items.map((w, i) => (
        <div key={i} className="waiting-item">
          <div>
            <span className="tag">{w.kind === "command" ? "Command" : "Question"}</span> <b>{w.title}</b>
          </div>
          <div className="small muted">
            {w.reason} · {ago(w.since)}
            {w.kind === "question" && !w.yours ? " · anyone on a PC can take it" : ""}
          </div>
        </div>
      ))}
    </div>
  );
}

/** On the PC after taking over: what waited for it, once, until dismissed. */
export function PcWaitedBanner({ items, go }: { items: WaitingForPc[]; go: (section: "questions" | "commands") => void }) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  const key = items.map((i) => `${i.kind}:${i.title}:${i.since}`).join("|");
  if (!items.length || dismissed === key) return null;
  const commands = items.filter((i) => i.kind === "command").length;
  return (
    <div className="banner info">
      <div className="grow">
        <b>
          {items.length} thing{items.length > 1 ? "s" : ""} waited for your PC:
        </b>{" "}
        {items
          .slice(0, 3)
          .map((i) => i.title)
          .join("; ")}
        {items.length > 3 ? "…" : ""}
      </div>
      {commands > 0 && <button onClick={() => go("commands")}>Commands</button>}
      {commands < items.length && <button onClick={() => go("questions")}>Questions</button>}
      <button className="link" aria-label="Dismiss" onClick={() => setDismissed(key)}>
        ✕
      </button>
    </div>
  );
}

/** Settings > Phone on the PC (client 0007 decision 8): add a phone with a QR code, or remove the paired one. */
export function PhoneCard({ hub }: { hub: HubState }) {
  const phone = hub.devices.find((d) => d.kind === "phone");
  const [pairing, setPairing] = useState<{ code: string; url: string | null; expiresAt: string; qr: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!pairing) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [pairing]);
  // A new phone paired: the QR has done its job.
  const phoneSince = phone?.lastSeen ?? null;
  useEffect(() => {
    if (pairing && phone?.online) setPairing(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phoneSince, phone?.online]);
  const left = pairing ? Math.max(0, Math.round((Date.parse(pairing.expiresAt) - now) / 1000)) : 0;
  const add = async () => {
    setError(null);
    const r = await api().pairPhone();
    if ("error" in r) return setError(r.error);
    const qr = r.url ? await QRCode.toDataURL(r.url, { margin: 1, width: 240 }) : null;
    setPairing({ ...r, qr });
    setNow(Date.now());
  };
  return (
    <div className="card stack" aria-label="Phone">
      <h2>Phone</h2>
      {phone ? (
        <div className="spread">
          <div>
            <b>{phone.name ?? "Your phone"}</b>{" "}
            <span className="muted small">{phone.online ? "connected now" : phone.lastSeen ? `last used ${ago(phone.lastSeen)}` : "paired"}</span>
          </div>
          <button
            className="danger"
            onClick={async () => {
              if (confirm("Remove this phone? It's signed out at once; you can pair it again later.")) setError(await api().removeDevice("phone"));
            }}
          >
            Remove
          </button>
        </div>
      ) : (
        <p className="muted">Use Huddle on your phone for questions, messages and planning; work that needs the codebase waits for this PC.</p>
      )}
      {hub.phones && !hub.phones.ready && (
        <p className="small">
          Phones need HTTPS through Tailscale on the hub's computer{hub.phones.hint ? ": " : "."}
          {hub.phones.hint && <code>{hub.phones.hint}</code>}
        </p>
      )}
      {pairing && left > 0 ? (
        <div className="pairing stack">
          {pairing.qr ? <img src={pairing.qr} alt="QR code to pair your phone" width={240} height={240} /> : null}
          <p>
            Scan it with your phone's camera{pairing.url ? "" : " (the hub has no HTTPS address yet)"}, or open <code>{pairing.url ?? "the hub's /m/ page"}</code> and enter{" "}
            <b className="code">{pairing.code}</b>.
          </p>
          <p className="muted small">
            Valid for {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}, once. {phone ? "Pairing a new phone replaces the one above." : ""}
          </p>
        </div>
      ) : (
        <div>
          <button className="primary" onClick={() => void add()}>
            {phone ? "Pair another phone" : "Add a phone"}
          </button>
        </div>
      )}
      {error && <div className="error">{error}</div>}
    </div>
  );
}

/** The phone's own settings (client 0007 decisions 6, 8): notifications and this phone. */
export function ThisPhoneCard({ snap }: { snap: Snapshot }) {
  const p = snap.phone!;
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <div className="card stack" aria-label="Notifications">
        <h2>Notifications</h2>
        {p.notifications === "granted" ? (
          <p>On: Huddle tells you when questions wait for you, when something needs your PC{snap.hub?.person?.hubOwner ? ", and about approvals and planning" : ""}.</p>
        ) : p.notifications === "denied" ? (
          <p className="muted">Blocked in the browser's site settings for this page. Allow notifications there, then come back.</p>
        ) : p.notifications === "unsupported" ? (
          <p className="muted">{p.installed ? "This browser can't show notifications." : "Install Huddle to the home screen (browser menu → Install app) to get notifications."}</p>
        ) : (
          <>
            <p className="muted">Huddle tells you when questions wait for you or something needs your PC.</p>
            <div>
              <button className="primary" onClick={() => void api().enableNotifications?.()}>
                Turn on notifications
              </button>
            </div>
          </>
        )}
      </div>
      <div className="card stack" aria-label="This phone">
        <h2>This phone</h2>
        <p className="muted small">Signed in to {snap.hub?.address.replace(/^wss?:\/\/|\/ws$/g, "")} as {snap.hub?.person?.name}. Huddle asks for your fingerprint or screen lock each time it opens.</p>
        <div>
          <button
            className="danger"
            onClick={async () => {
              if (confirm("Sign this phone out? Pair it again from Huddle on your PC to come back.")) setError(await api().removeDevice("phone"));
            }}
          >
            Sign out this phone
          </button>
        </div>
        {error && <div className="error">{error}</div>}
      </div>
    </>
  );
}

/** A person's devices in Hub > Users, with sign-out for the hub owner. */
export function DeviceList({ personId, devices, onRevoke }: { personId: number; devices: DeviceInfo[] | undefined; onRevoke: (personId: number, kind: "pc" | "phone") => void }) {
  if (!devices?.length) return <span className="muted small">no device signed in</span>;
  return (
    <span className="devices">
      {devices.map((d) => (
        <span key={d.kind} className="device">
          <span className={`dot ${d.online ? "ok" : ""}`} />
          {d.kind === "pc" ? "PC" : "Phone"}
          {d.name ? ` (${d.name})` : ""}
          <span className="muted small">{d.online ? " now" : d.lastSeen ? ` ${ago(d.lastSeen)}` : ""}</span>
          <button className="link small" title={`Sign out this ${d.kind === "pc" ? "PC" : "phone"}`} onClick={() => onRevoke(personId, d.kind)}>
            sign out
          </button>
        </span>
      ))}
    </span>
  );
}
