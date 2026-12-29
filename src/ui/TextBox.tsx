// A text field: one line (Enter sends) or several (Enter adds a line, Ctrl+D sends).
// Esc cancels. Used for Other answers, skip/pass reasons, questions to the lead.
import { Box, Text, useInput } from "ink";
import React, { useState } from "react";

export interface TextBoxProps {
  label: string;
  initial?: string;
  multiline?: boolean;
  max?: number;
  /** An empty text is allowed (e.g. an optional pass reason). */
  allowEmpty?: boolean;
  onDone: (text: string) => void;
  onCancel: () => void;
}

export function TextBox({ label, initial = "", multiline = false, max = 4000, allowEmpty = false, onDone, onCancel }: TextBoxProps) {
  const [text, setText] = useState(initial);
  useInput((input, key) => {
    if (key.escape) return onCancel();
    if ((multiline && key.ctrl && input === "d") || (!multiline && key.return)) {
      if (text.trim() || allowEmpty) onDone(text);
      return;
    }
    if (multiline && key.return) return setText((t) => (t + "\n").slice(0, max));
    if (key.backspace || key.delete) return setText((t) => t.slice(0, -1));
    if (key.ctrl || key.meta || key.tab || key.upArrow || key.downArrow || key.leftArrow || key.rightArrow) return;
    if (input) setText((t) => (t + input.replace(/\r\n?/g, "\n")).slice(0, max));
  });
  const lines = text.split("\n");
  return (
    <Box flexDirection="column" borderStyle="round" borderColor="cyan" paddingX={1}>
      <Text bold>{label}</Text>
      {lines.map((l, i) => (
        <Text key={i}>
          {l}
          {i === lines.length - 1 ? <Text inverse> </Text> : null}
        </Text>
      ))}
      <Text dimColor>
        {multiline ? "Enter: new line · Ctrl+D: done" : "Enter: done"} · Esc: cancel · {text.length}/{max}
      </Text>
    </Box>
  );
}
