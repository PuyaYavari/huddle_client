// Changes (client 0004 decision 4): send what you changed in your copy as a recommendation
// with a note (text files only; binary files are left out and named), and see the outcome of
// past recommendations.
import { useState } from "react";
import type { SessionState } from "../../../core/session";
import { api } from "../api";

export function Changes({
  s,
  folder,
  local = false,
}: {
  s: SessionState;
  folder: string | null;
  local?: boolean;
}) {
  const [note, setNote] = useState("");
  const past = [...s.recommendations].reverse();
  return (
    <div className="stack">
      <h1>Changes</h1>
      {local ? (
        <div className="card stack">
          <h2>You're on the host's computer</h2>
          <p>
            Huddle uses the codebase itself here (<code>{folder}</code>), so
            your edits are already in it: there's nothing to send. Tell the lead
            about them in Messages if it should know.
          </p>
        </div>
      ) : (
        <div className="card stack">
          <h2>Recommend your changes</h2>
          <p>
            Edit files in your copy of the project to try things, then send them
            here; you don't commit them. The builder on the host looks at them
            and may ask you about them. Your copy refuses commits and pushes: an
            accepted change is committed on the host, and you get it with the
            next fetch.
          </p>
          {folder && (
            <p className="muted small">
              Your copy: <code>{folder}</code>{" "}
              <button
                className="link small"
                onClick={() => void api().openFolder()}
              >
                Open folder
              </button>
            </p>
          )}
          <textarea
            placeholder="What did you change, and why?"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={4000}
          />
          <p className="muted small">
            Text files only, up to 1 MB in all. Binary files (textures, sounds)
            are left out and named in the note; describe them to the lead
            instead.
          </p>
          <div className="row">
            <button
              className="primary"
              disabled={!note.trim() || s.busy || s.connection !== "connected"}
              onClick={() => {
                void api().recommend(note.trim());
                setNote("");
              }}
            >
              Send as recommendation
            </button>
          </div>
        </div>
      )}
      <div className="card">
        <h2>Past recommendations</h2>
        {past.length === 0 ? (
          <p className="muted">None sent from this computer yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Note</th>
                <th>Sent</th>
                <th>Outcome</th>
              </tr>
            </thead>
            <tbody>
              {past.map((r, i) => (
                <tr key={`${r.id ?? "x"}-${i}`}>
                  <td>{r.id ?? "?"}</td>
                  <td style={{ whiteSpace: "pre-wrap" }}>{r.note}</td>
                  <td className="muted small">
                    {new Date(r.sentAt).toLocaleString()}
                  </td>
                  <td>
                    {!r.outcome ? (
                      <span className="pill">waiting</span>
                    ) : r.outcome.accepted ? (
                      <>
                        <span className="pill ok">taken</span>
                        {r.outcome.commit && (
                          <code> {r.outcome.commit.slice(0, 7)}</code>
                        )}
                        <div className="small">{r.outcome.reason}</div>
                      </>
                    ) : (
                      <>
                        <span className="pill bad">not taken</span>
                        <div className="small">{r.outcome.reason}</div>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
