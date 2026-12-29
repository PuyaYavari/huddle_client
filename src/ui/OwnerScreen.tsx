// The owner's commands (host 0002 decision 12, host 0001): queue, hand on, activity,
// invites, revoke, developers. Typed on one line; output shows below.
import { Box, Text, useInput } from "ink";
import React, { useState } from "react";
import type { Session } from "../session.js";

export function OwnerScreen({ session, onBack }: { session: Session; onBack: () => void }) {
  const [line, setLine] = useState("");
  const [output, setOutput] = useState<string[]>(["Type help for the commands. Esc: back."]);
  useInput((input, key) => {
    if (key.escape) return onBack();
    if (key.return) {
      const cmd = line;
      setLine("");
      void session.command(cmd).then((lines) => setOutput([`> ${cmd}`, ...lines]));
      return;
    }
    if (key.backspace || key.delete) return setLine((l) => l.slice(0, -1));
    if (key.ctrl || key.meta || key.tab || key.upArrow || key.downArrow || key.leftArrow || key.rightArrow) return;
    if (input) setLine((l) => l + input.replace(/[\r\n]/g, ""));
  });
  return (
    <Box flexDirection="column">
      <Text bold>Owner</Text>
      <Box flexDirection="column" marginY={1}>
        {output.map((l, i) => (
          <Text key={i} wrap="truncate-end">
            {l}
          </Text>
        ))}
      </Box>
      <Text>
        <Text color="cyan">› </Text>
        {line}
        <Text inverse> </Text>
      </Text>
    </Box>
  );
}
