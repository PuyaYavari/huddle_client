import type { ClientMessage, HostMessage, QuestionView, WithoutId } from "@huddle/protocol";
import type { Transport } from "../src/session.js";

/** Records requests; replies come from a handler the test sets. */
export class FakeTransport implements Transport {
  sent: WithoutId<ClientMessage>[] = [];
  reply: (m: WithoutId<ClientMessage>) => HostMessage | Promise<HostMessage> = () => ({ type: "ok", id: "r", replyTo: "x" });
  async request(m: WithoutId<ClientMessage>): Promise<HostMessage> {
    this.sent.push(m);
    return this.reply(m);
  }
  last<T extends ClientMessage["type"]>(type: T) {
    return this.sent.filter((m) => m.type === type).at(-1) as Extract<WithoutId<ClientMessage>, { type: T }> | undefined;
  }
}

export function question(id: number, extra: Partial<QuestionView> = {}): QuestionView {
  return {
    id,
    topic: "features/0002-x/README.md",
    text: `Question ${id}?`,
    options: [{ label: "Yes", description: "the usual way" }, { label: "No" }, { label: "Maybe" }],
    multiSelect: false,
    clarifications: [],
    ...extra,
  };
}

export function batch(batchId: number, questions: QuestionView[]): Extract<HostMessage, { type: "batch" }> {
  return { type: "batch", id: `b${batchId}`, batchId, questions, deliveredAt: new Date().toISOString() };
}

export const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

export const KEY = { up: "\u001B[A", down: "\u001B[B", right: "\u001B[C", left: "\u001B[D", enter: "\r", esc: "\u001B", ctrlD: "\u0004", back: "\u007F" };
