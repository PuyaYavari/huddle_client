// Commands (client 0004 decision 3): a command waiting for approval (with what the machine is
// missing, if anything), the running one with live output, Stop and the Report box beside it,
// and a history of past commands (click to see the output again).
import { useEffect, useRef, useState } from "react";
import type { CommandState, SessionState } from "../../../core/session";
import { api } from "../api";

export function Commands({ s }: { s: SessionState }) {
  const [openId, setOpenId] = useState<number | null>(null);
  const asking = s.commands.filter((c) => c.phase === "asking");
  const active = s.commands.filter((c) => c.phase === "preparing" || c.phase === "running" || c.phase === "sending");
  const done = s.commands.filter((c) => c.phase === "done").reverse();
  const open = done.find((c) => c.msg.commandId === openId);
  return (
    <div className="stack">
      <h1>Commands</h1>
      {asking.map((c) => (
        <Asking key={c.msg.commandId} c={c} />
      ))}
      {active.map((c) => (
        <Running key={c.msg.commandId} c={c} />
      ))}
      {!asking.length && !active.length && <div className="card empty">Nothing running. When the host needs something run on your machine, it shows up here.</div>}
      {done.length > 0 && (
        <div className="card">
          <h2>History</h2>
          {done.map((c) => (
            <div key={c.msg.commandId} className="history-row" onClick={() => setOpenId(openId === c.msg.commandId ? null : c.msg.commandId)}>
              <span>
                <b>{c.msg.name ?? c.msg.run}</b> <span className="muted small">{new Date(c.receivedAt).toLocaleString()}</span>
              </span>
              <ExitPill c={c} />
              <span className="muted small">{c.result}</span>
            </div>
          ))}
          {open && (
            <div>
              <h3>Output of {open.msg.name ?? open.msg.run}</h3>
              <Output lines={open.output} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ExitPill({ c }: { c: CommandState }) {
  if (c.exitCode === 0) return <span className="pill ok">exit 0</span>;
  if (c.exitCode === undefined || c.exitCode === null) return <span className="pill warn">{c.result?.startsWith("Stopped") ? "stopped" : "no exit code"}</span>;
  return <span className="pill bad">exit {c.exitCode}</span>;
}

function Asking({ c }: { c: CommandState }) {
  const [reason, setReason] = useState("");
  const [declining, setDeclining] = useState(false);
  return (
    <div className="card">
      <h2>The host wants to run {c.msg.name ? `"${c.msg.name}"` : "a one-off command"}</h2>
      <p>
        <code>{c.msg.run}</code>
        {c.msg.cwd && <span className="muted"> in {c.msg.cwd}</span>}
      </p>
      <p className="muted">Why: {c.msg.why}</p>
      <p className="muted small">It first gets commit {c.msg.commit.slice(0, 7)} from the host; your local changes are put aside (git stash) if there are any.</p>
      {c.msg.files.length > 0 && <p className="muted small">Afterwards it sends back: {c.msg.files.join(", ")}</p>}
      {c.changedFrom && (
        <div className="error">
          You always allowed "{c.msg.name}", but its command changed. It was: <code>{c.changedFrom}</code>
        </div>
      )}
      {c.missing && c.missing.length > 0 && (
        <div className="error">
          This machine is missing what the command needs:
          <ul>
            {c.missing.map((m) => (
              <li key={m}>{m}</li>
            ))}
          </ul>
          It will probably fail. See Settings → Checks for how to fix it.
        </div>
      )}
      {declining ? (
        <div className="stack">
          <input type="text" autoFocus placeholder="Why not? (optional, goes to the lead)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="row">
            <button className="danger" onClick={() => void api().decideCommand(c.msg.commandId, "declined", reason.trim() || undefined)}>
              Decline
            </button>
            <button onClick={() => setDeclining(false)}>Back</button>
          </div>
        </div>
      ) : (
        <div className="row">
          <button className="primary" onClick={() => void api().decideCommand(c.msg.commandId, "once")}>
            Run once
          </button>
          {c.msg.name && <button onClick={() => void api().decideCommand(c.msg.commandId, "always")}>Always allow "{c.msg.name}"</button>}
          <button onClick={() => setDeclining(true)}>Decline…</button>
        </div>
      )}
    </div>
  );
}

function Running({ c }: { c: CommandState }) {
  const [report, setReport] = useState("");
  const phase = c.phase === "preparing" ? "Getting the code from the host…" : c.phase === "sending" ? "Sending the results…" : "Running";
  return (
    <div className="card">
      <div className="spread">
        <h2>
          {c.msg.name ?? c.msg.run} <span className="muted small">{phase}</span>
        </h2>
        {c.phase === "running" && (
          <button className="danger" onClick={() => void api().stopCommand(c.msg.commandId)}>
            Stop
          </button>
        )}
      </div>
      <div className="split">
        <Output lines={c.output.length ? c.output : c.lines} />
        <div className="stack">
          <b>Report</b>
          <p className="muted small">Tell the lead what you see while testing; send as often as you like.</p>
          <textarea style={{ minHeight: 140 }} value={report} onChange={(e) => setReport(e.target.value)} placeholder="e.g. the new block shows, but its texture is missing" />
          <button
            className="primary"
            disabled={!report.trim()}
            onClick={() => {
              void api().reportCommand(c.msg.commandId, report.trim());
              setReport("");
            }}
          >
            Send report
          </button>
        </div>
      </div>
    </div>
  );
}

function Output({ lines }: { lines: string[] }) {
  const ref = useRef<HTMLPreElement>(null);
  const [follow, setFollow] = useState(true);
  useEffect(() => {
    if (follow && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  }, [lines.length, follow]);
  return (
    <pre
      ref={ref}
      className="output mono"
      onScroll={(e) => {
        const el = e.currentTarget;
        setFollow(el.scrollTop + el.clientHeight >= el.scrollHeight - 20);
      }}
    >
      {lines.join("\n") || "(no output yet)"}
    </pre>
  );
}
