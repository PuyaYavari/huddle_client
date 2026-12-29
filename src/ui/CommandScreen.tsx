// A command from the host (client 0003, product decision 6): the developer sees what will run
// and approves it once, always (named commands) or declines; while it runs, the last lines of
// output show and the Report box tells the lead what they see (host 0004 decision 5).
import { Box, Text, useInput } from "ink";
import React, { useState } from "react";
import type { CommandState, Session } from "../session.js";
import { TextBox } from "./TextBox.js";

export function CommandScreen({ session, command }: { session: Session; command: CommandState }) {
  const [typing, setTyping] = useState<null | "decline" | "report">(null);
  const m = command.msg;
  const id = m.commandId;
  useInput(
    (input, key) => {
      if (command.phase === "asking") {
        if (input === "1") void session.decideCommand(id, "once");
        if (input === "2" && m.name) void session.decideCommand(id, "always");
        if (input === "3") setTyping("decline");
      } else if (command.phase === "running") {
        if (input === "r") setTyping("report");
        if (input === "x") session.stopCommand(id);
      } else if (command.phase === "done") {
        if (key.return || input === "d") session.dismissCommand(id);
        if (input === "r") setTyping("report");
      }
    },
    { isActive: typing === null },
  );
  return (
    <Box flexDirection="column">
      <Text bold color="yellow">
        {command.phase === "asking" ? "The host asks you to run a command" : `Command ${id}${m.name ? ` (${m.name})` : ""}`}
      </Text>
      <Box flexDirection="column" borderStyle="single" borderColor="gray" paddingX={1}>
        <Text wrap="wrap">
          <Text bold>{m.run}</Text>
          {m.cwd ? <Text dimColor> (in {m.cwd})</Text> : null}
        </Text>
        <Text dimColor>
          {m.name ? `named command "${m.name}"` : "a one-off command"} · at commit {m.commit.slice(0, 7)} (fetched from the host first)
        </Text>
        <Text wrap="wrap" dimColor>Why: {m.why}</Text>
        {m.files.length > 0 && <Text dimColor>Sends back afterwards: {m.files.join(", ")}</Text>}
        {command.changedFrom && (
          <Text color="yellow" wrap="wrap">
            You always allowed "{m.name}" before, but it was "{command.changedFrom}" then: the command changed.
          </Text>
        )}
      </Box>
      {command.phase !== "asking" && (
        <Box flexDirection="column" marginTop={1}>
          <Text dimColor>
            {command.phase === "preparing" ? "Getting the code…" : command.phase === "running" ? "Running…" : command.phase === "sending" ? "Sending the result…" : command.result}
          </Text>
          {command.lines.map((l, i) => (
            <Text key={i} wrap="truncate-end">
              {l}
            </Text>
          ))}
        </Box>
      )}
      {typing ? (
        <TextBox
          label={typing === "decline" ? "Why not (optional)" : "Report to the lead: what do you see?"}
          multiline
          allowEmpty={typing === "decline"}
          onCancel={() => setTyping(null)}
          onDone={(text) => {
            if (typing === "decline") void session.decideCommand(id, "declined", text.trim() || undefined);
            else void session.reportCommand(id, text);
            setTyping(null);
          }}
        />
      ) : command.phase === "asking" ? (
        <Text>
          <Text color="cyan">[1]</Text> Run once {m.name ? <><Text color="cyan">[2]</Text> Always allow "{m.name}" </> : null}<Text color="cyan">[3]</Text> Decline
        </Text>
      ) : command.phase === "running" ? (
        <Text>
          <Text color="cyan">[r]</Text> Report what you see <Text color="cyan">[x]</Text> Stop it
        </Text>
      ) : command.phase === "done" ? (
        <Text>
          <Text color="cyan">[Enter]</Text> Close <Text color="cyan">[r]</Text> Report
        </Text>
      ) : null}
    </Box>
  );
}
