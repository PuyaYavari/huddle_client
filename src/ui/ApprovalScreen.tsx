// The owner approves or declines an outward step the host's Claude wants to take
// (a push, a release...) that the codebase's CLAUDE.md doesn't hand over (host 0003 decision 4).
import { Box, Text, useInput } from "ink";
import React, { useState } from "react";
import type { ApprovalMsg, Session } from "../session.js";
import { TextBox } from "./TextBox.js";

export function ApprovalScreen({ session, approval }: { session: Session; approval: ApprovalMsg }) {
  const [noting, setNoting] = useState<null | "approve" | "decline">(null);
  useInput(
    (input) => {
      if (input === "1") void session.approvalDecision(approval.approvalId, true);
      if (input === "2") setNoting("decline");
      if (input === "3") setNoting("approve");
    },
    { isActive: noting === null },
  );
  return (
    <Box flexDirection="column">
      <Text bold color="yellow">
        The {approval.requestedBy} asks for your approval
      </Text>
      <Box flexDirection="column" borderStyle="single" borderColor="gray" paddingX={1}>
        <Text wrap="wrap" bold>{approval.what}</Text>
        <Text wrap="wrap" dimColor>Why: {approval.why}</Text>
      </Box>
      {noting ? (
        <TextBox
          label={noting === "decline" ? "Why not (optional)" : "Note for it (optional)"}
          multiline
          allowEmpty
          onCancel={() => setNoting(null)}
          onDone={(text) => void session.approvalDecision(approval.approvalId, noting === "approve", text.trim() || undefined)}
        />
      ) : (
        <Text>
          <Text color="cyan">[1]</Text> Approve <Text color="cyan">[2]</Text> Decline <Text color="cyan">[3]</Text> Approve with a note
        </Text>
      )}
    </Box>
  );
}
