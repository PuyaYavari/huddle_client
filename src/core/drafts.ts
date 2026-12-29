// A question's draft answer and its helpers (client 0002 decision 1). Plain code, no Node
// imports: the desktop app's window uses these too.
import type { QuestionView } from "@huddle/protocol";

/** How the developer handles one question; the recommended option is pre-selected (client 0002 decision 1). */
export type Draft =
  | { kind: "answer"; choices: number[]; other?: string }
  | { kind: "skip"; reason: string }
  | { kind: "pass"; reason?: string };

export function defaultDraft(q: QuestionView): Draft {
  return { kind: "answer", choices: [0] };
}

/** A draft that can be submitted as it is. */
export function draftComplete(q: QuestionView, d: Draft | undefined): boolean {
  if (!d) return false;
  if (d.kind === "skip") return d.reason.trim().length > 0;
  if (d.kind === "pass") return true;
  return d.choices.length > 0 || (d.other?.trim().length ?? 0) > 0;
}

export function describeDraft(q: QuestionView, d: Draft | undefined): string {
  if (!d) return "not answered";
  if (d.kind === "skip") return `skip: ${d.reason || "(reason needed)"}`;
  if (d.kind === "pass") return `ask someone else${d.reason ? `: ${d.reason}` : ""}`;
  const parts = d.choices.map((c) => q.options[c]?.label ?? "?");
  if (d.other) parts.push(`Other: ${d.other.replace(/\n/g, " / ")}`);
  return parts.join("; ") || "nothing chosen";
}
