import type { OrchestrationV2UserInputQuestion } from "@t3tools/contracts";

export function snoozedQuestionUntil(
  question: Pick<OrchestrationV2UserInputQuestion, "forkRevision" | "forkSnoozedUntil"> | undefined,
  nowMs: number,
) {
  const until = question?.forkSnoozedUntil;
  return question?.forkRevision && until && Date.parse(until) > nowMs ? until : null;
}

export function snoozedDraftUntil(
  draft: { readonly forkSnoozedUntil?: string | null | undefined } | undefined,
  nowMs: number,
) {
  const until = draft?.forkSnoozedUntil;
  return until && Date.parse(until) > nowMs ? until : null;
}
