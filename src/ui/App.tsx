// The client's screen (client 0002): a header with the host's state, then the idle screen,
// a batch, a collision, the owner's commands or a message to the lead.
import { Box, Text, useApp, useInput } from "ink";
import React, { useState, useSyncExternalStore } from "react";
import type { Session, SessionState } from "../session.js";
import { BatchScreen } from "./BatchScreen.js";
import { ApprovalScreen } from "./ApprovalScreen.js";
import { CollisionScreen } from "./CollisionScreen.js";
import { CommandScreen } from "./CommandScreen.js";
import { OwnerScreen } from "./OwnerScreen.js";
import { TextBox } from "./TextBox.js";

export function App({ session, onQuit }: { session: Session; onQuit?: () => void }) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const [screen, setScreen] = useState<"idle" | "owner" | "message" | "recommend">("idle");
  const { exit } = useApp();
  const quit = () => {
    onQuit?.();
    exit();
  };

  let body: React.ReactNode;
  if (state.connection === "refused") {
    body = <Refused message={state.refusedMessage ?? ""} onQuit={quit} />;
  } else if (screen === "owner") {
    body = <OwnerScreen session={session} onBack={() => setScreen("idle")} />;
  } else if (screen === "message") {
    body = (
      <TextBox
        label="Message to the lead (a separate question, or anything worth mentioning)"
        multiline
        onCancel={() => setScreen("idle")}
        onDone={(text) => {
          void session.messageLead(text);
          setScreen("idle");
        }}
      />
    );
  } else if (screen === "recommend") {
    body = (
      <TextBox
        label="Recommend your local changes to the host: what do they do, and why?"
        multiline
        onCancel={() => setScreen("idle")}
        onDone={(text) => {
          void session.recommend(text);
          setScreen("idle");
        }}
      />
    );
  } else if (state.approvals.length > 0) {
    body = <ApprovalScreen key={state.approvals[0]!.approvalId} session={session} approval={state.approvals[0]!} />;
  } else if (state.commands.length > 0) {
    body = <CommandScreen key={state.commands[0]!.msg.commandId} session={session} command={state.commands[0]!} />;
  } else if (state.collisions.length > 0) {
    body = <CollisionScreen session={session} collision={state.collisions[0]!} />;
  } else if (state.batch) {
    body = <BatchScreen key={state.batch.batchId} session={session} batch={state.batch} busy={state.busy} />;
  } else {
    body = (
      <Idle session={session} state={state} onOwner={() => setScreen("owner")} onMessage={() => setScreen("message")} onRecommend={() => setScreen("recommend")} onQuit={quit} />
    );
  }

  return (
    <Box flexDirection="column">
      <Header state={state} />
      {body}
      <Notices state={state} />
    </Box>
  );
}

function Header({ state }: { state: SessionState }) {
  const s = state.status;
  const host =
    state.connection === "connected" && s
      ? s.state === "running"
        ? <Text color="green">host running</Text>
        : s.state === "paused"
          ? <Text color="yellow">host paused{s.reason ? `: ${s.reason}` : ""}</Text>
          : <Text color="yellow">host shutting down</Text>
      : state.connection === "offline"
        ? <Text color="red">host offline{state.retryInMs ? `, retrying in ${Math.round(state.retryInMs / 1000)} s` : ""} (work waits until it's back)</Text>
        : state.connection === "refused"
          ? <Text color="red">refused</Text>
          : <Text dimColor>connecting…</Text>;
  return (
    <Box borderStyle="round" borderColor="gray" paddingX={1} flexDirection="column" marginBottom={1}>
      <Text>
        <Text bold color="cyan">Huddle</Text>
        {state.me ? <Text> · {state.me.name}{state.me.role === "owner" ? " (owner)" : ""}</Text> : null} · {host}
      </Text>
      {s && state.connection === "connected" && (
        <Text dimColor>online: {s.online.map((d) => (d.role === "owner" ? `${d.name} (owner)` : d.name)).join(", ") || "nobody"}</Text>
      )}
    </Box>
  );
}

function Idle({
  session,
  state,
  onOwner,
  onMessage,
  onRecommend,
  onQuit,
}: {
  session: Session;
  state: SessionState;
  onOwner: () => void;
  onMessage: () => void;
  onRecommend: () => void;
  onQuit: () => void;
}) {
  const isOwner = state.me?.role === "owner";
  useInput((input) => {
    if (input === "g" && state.connection === "connected" && !state.busy) void session.requestBatch();
    if (input === "m" && state.connection === "connected") onMessage();
    if (input === "s" && state.connection === "connected" && session.canRecommend) onRecommend();
    if (input === "o" && isOwner && state.connection === "connected") onOwner();
    if (input === "q") onQuit();
  });
  const { count, topics } = state.waiting;
  return (
    <Box flexDirection="column">
      <Text>
        <Text bold color={count ? "yellow" : undefined}>
          {count === 0 ? "No questions waiting for you" : `${count} question${count === 1 ? "" : "s"} waiting (${topics} topic${topics === 1 ? "" : "s"})`}
        </Text>
      </Text>
      <Box flexDirection="column" marginTop={1}>
        <Text>
          <Text color="cyan">[g]</Text> Get next question batch
        </Text>
        <Text>
          <Text color="cyan">[m]</Text> Message the lead
        </Text>
        {session.canRecommend && (
          <Text>
            <Text color="cyan">[s]</Text> Suggest my local changes to the host (a recommended change)
          </Text>
        )}
        {isOwner && (
          <Text>
            <Text color="cyan">[o]</Text> Owner: queue, hand on, activity, invites
          </Text>
        )}
        <Text>
          <Text color="cyan">[q]</Text> Quit
        </Text>
      </Box>
    </Box>
  );
}

function Refused({ message, onQuit }: { message: string; onQuit: () => void }) {
  useInput(() => onQuit());
  return (
    <Box flexDirection="column">
      <Text color="red">The host refused the connection: {message}</Text>
      <Text dimColor>Press any key to quit.</Text>
    </Box>
  );
}

function Notices({ state }: { state: SessionState }) {
  if (state.notices.length === 0) return null;
  return (
    <Box flexDirection="column" marginTop={1}>
      {state.notices.map((n, i) => (
        <Text key={i} wrap="wrap" color={n.kind === "lead" ? "magenta" : n.kind === "warn" ? "yellow" : "gray"}>
          [{n.at}] {n.text}
        </Text>
      ))}
    </Box>
  );
}
