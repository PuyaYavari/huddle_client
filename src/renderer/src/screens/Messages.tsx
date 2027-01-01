// Messages (client 0004 decisions 5, 10): one conversation with the lead, from the host's store:
// your messages and its replies, and the clarifications you asked on questions, in time order,
// with a box at the bottom for a new message.
import { useEffect, useRef, useState } from "react";
import type { SessionState } from "../../../core/session";
import { api } from "../api";

export function Messages({ s }: { s: SessionState }) {
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  // Braces matter: newer Chromium returns a Promise from scrollIntoView, which React would take for a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [s.history.length]);
  const send = () => {
    if (!text.trim()) return;
    void api().messageLead(text.trim());
    setText("");
  };
  return (
    <div className="stack" style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <h1 className="page-title">Messages</h1>
      <p className="muted">Anything for the lead: a separate question, something it should know, a doubt about the plan.</p>
      <div className="chat" style={{ flex: 1 }}>
        {s.history.length === 0 && <div className="empty">No messages yet.</div>}
        {s.history.map((e) => (
          <div key={`${e.kind}-${e.ref}`} className="chat">
            <div className="bubble me">
              <div className="meta">
                {e.kind === "clarification" ? "You asked about a question" : "You"} · {new Date(e.at).toLocaleString()}
              </div>
              {e.question && <div className="muted small">On: "{e.question}"</div>}
              {e.text}
            </div>
            {e.reply ? (
              <div className="bubble lead">
                <div className="meta">Lead{e.repliedAt ? ` · ${new Date(e.repliedAt).toLocaleString()}` : ""}</div>
                {e.reply}
              </div>
            ) : (
              <div className="muted small" style={{ alignSelf: "flex-end" }}>
                waiting for the lead…
              </div>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="stack">
        <textarea
          placeholder="Write to the lead (Ctrl+Enter sends)"
          value={text}
          maxLength={4000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.ctrlKey) send();
          }}
        />
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="primary" disabled={!text.trim() || s.connection !== "connected"} onClick={send}>
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
