// A collision (product decision 9): the two people see each other's answer and try to
// agree; if they don't, the owner decides.
import { Box, Text, useInput } from "ink";
import React, { useState } from "react";
import type { AnswerView } from "@huddle/protocol";
import type { CollisionMsg, Session } from "../session.js";
import { TextBox } from "./TextBox.js";

function AnswerBox({ title, a }: { title: string; a: AnswerView }) {
  return (
    <Box flexDirection="column" borderStyle="single" borderColor="gray" paddingX={1}>
      <Text bold>{title}</Text>
      <Text wrap="wrap" dimColor>Q{a.questionId}: {a.question}</Text>
      <Text wrap="wrap">{a.answer}</Text>
    </Box>
  );
}

export function CollisionScreen({ session, collision }: { session: Session; collision: CollisionMsg }) {
  const [writing, setWriting] = useState(false);
  const side = collision.role === "side";
  useInput(
    (input) => {
      if (side) {
        if (input === "1") void session.collisionChoice(collision.collisionId, "mine");
        if (input === "2") void session.collisionChoice(collision.collisionId, "theirs");
        if (input === "3") void session.collisionChoice(collision.collisionId, "owner");
      } else {
        if (input === "1") void session.collisionDecide(collision.collisionId, { answerId: collision.a.answerId });
        if (input === "2") void session.collisionDecide(collision.collisionId, { answerId: collision.b.answerId });
        if (input === "3") setWriting(true);
      }
    },
    { isActive: !writing },
  );
  return (
    <Box flexDirection="column">
      <Text bold color="red">
        {side ? "Your answer collides with someone else's" : "Two people couldn't agree: you decide"}
      </Text>
      <Text wrap="wrap">{collision.note}</Text>
      <AnswerBox title={side ? "Your answer" : `${collision.a.by}'s answer`} a={collision.a} />
      <AnswerBox title={`${collision.b.by}'s answer`} a={collision.b} />
      {writing ? (
        <TextBox
          label="Your decision"
          multiline
          onCancel={() => setWriting(false)}
          onDone={(text) => void session.collisionDecide(collision.collisionId, { text })}
        />
      ) : side ? (
        <Text>
          <Text color="cyan">[1]</Text> Keep mine <Text color="cyan">[2]</Text> Take {collision.b.by}'s <Text color="cyan">[3]</Text> Leave it to the owner
        </Text>
      ) : (
        <Text>
          <Text color="cyan">[1]</Text> {collision.a.by}'s <Text color="cyan">[2]</Text> {collision.b.by}'s <Text color="cyan">[3]</Text> Write my own
        </Text>
      )}
    </Box>
  );
}
