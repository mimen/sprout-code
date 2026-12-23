import type {
  OrchestrationV2TurnItem,
  OrchestrationV2UserInputQuestion,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

type Request = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;

function humanAnswer(item: Request) {
  const q = item.questions[0];
  if (
    item.status !== "completed" ||
    !item.completedAt ||
    item.forkResolvedBy !== "user" ||
    item.questionAnswer?.requestId !== item.requestId ||
    !item.requestId.startsWith("fork:inbox:") ||
    item.questions.length !== 1 ||
    !q?.forkRevision ||
    q.id !== `decision-${q.forkRevision}` ||
    q.forkSignInInstanceId ||
    q.forkManualAuth ||
    q.forkPreparedAction ||
    q.forkTask
  )
    return;
  const raw = item.questionAnswer.answers[q.id];
  const answer =
    typeof raw === "string"
      ? raw.trim()
      : Array.isArray(raw) && raw.every((value) => typeof value === "string")
        ? raw
            .map((value: string) => value.trim())
            .filter(Boolean)
            .join(", ")
        : "";
  if (!answer) return;
  return {
    requestId: item.requestId,
    ...(q.forkReportItemId ? { reportItemId: q.forkReportItemId } : {}),
    revision: q.forkRevision,
    question: q.question,
    answer: answer.length > 1200 ? answer.slice(0, 1200) + "…" : answer,
    answeredAt: DateTime.formatIso(item.completedAt),
    ...(item.forkWork ? { work: item.forkWork } : {}),
  };
}

export function recentInboxAnswers(
  threadId: ThreadId,
  items: readonly OrchestrationV2TurnItem[],
  requestId?: RuntimeRequestId,
) {
  return items
    .flatMap((item) =>
      item.threadId === threadId &&
      item.type === "user_input_request" &&
      (!requestId || item.requestId === requestId)
        ? (humanAnswer(item) ?? [])
        : [],
    )
    .sort((a, b) => b.answeredAt.localeCompare(a.answeredAt))
    .slice(0, 12);
}

// Compare the displayed revision. Context and option descriptions can change the
// decision even when the report ID and button labels stay the same.
function sameDecision(a: OrchestrationV2UserInputQuestion, b: OrchestrationV2UserInputQuestion) {
  return (
    a.forkReportItemId === b.forkReportItemId &&
    (a.forkReportItemId
      ? a.options.length > 0 || a.question === b.question
      : a.header === b.header && a.question === b.question) &&
    a.forkContext === b.forkContext &&
    Boolean(a.multiSelect) === Boolean(b.multiSelect) &&
    Boolean(a.forkTask) === Boolean(b.forkTask) &&
    Boolean(a.forkManualAuth) === Boolean(b.forkManualAuth) &&
    a.forkSignInInstanceId === b.forkSignInInstanceId &&
    a.options.length === b.options.length &&
    a.options.every((option, index) => {
      const other = a.forkReportItemId
        ? b.options.find((candidate) => candidate.label === option.label)
        : b.options[index];
      return (
        option.label === other?.label &&
        option.description === other.description &&
        option.preview === other.preview
      );
    })
  );
}

export function duplicateInboxQuestion(
  threadId: ThreadId,
  items: readonly OrchestrationV2TurnItem[],
  q: OrchestrationV2UserInputQuestion,
) {
  for (const item of items) {
    if (
      item.threadId !== threadId ||
      item.type !== "user_input_request" ||
      !item.requestId.startsWith("fork:inbox:") ||
      !item.questions[0]?.forkRevision ||
      !sameDecision(item.questions[0], q)
    )
      continue;
    if (item.status === "waiting" || humanAnswer(item)) return item;
  }
  return undefined;
}
