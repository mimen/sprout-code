import { ForkPreparedAction } from "./forkPreparedAction.ts";
export * from "./forkPreparedAction.ts";
import { ForkBotItemId, ForkBotReportedDue, ForkTaskCommitment } from "./forkBots.ts";
import { ProviderDriverKind, ProviderInstanceId } from "./providerInstance.ts";
import * as Schema from "effect/Schema";
import {
  CommandId,
  IsoDateTime,
  PositiveInt,
  RunId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";

export const ForkInboxSnooze = Schema.Struct({
  type: Schema.Literal("thread.user-input.snooze"),
  threadId: ThreadId,
  requestId: RuntimeRequestId,
  commandId: CommandId,
  revision: PositiveInt,
  snoozedUntil: Schema.NullOr(IsoDateTime),
});
export type ForkInboxSnooze = typeof ForkInboxSnooze.Type;

const label = TrimmedNonEmptyString.check(Schema.isMaxLength(240));
export const ForkInboxQuestion = Schema.Struct({
  task: Schema.optional(Schema.Boolean),
  commitment: Schema.optional(ForkTaskCommitment),
  preparedAction: Schema.optional(ForkPreparedAction),
  manualAuth: Schema.optional(Schema.Boolean),
  reportItemId: Schema.optional(ForkBotItemId),
  signInInstanceId: Schema.optional(ProviderInstanceId),
  header: label,
  question: TrimmedNonEmptyString.check(Schema.isMaxLength(2000)),
  context: TrimmedNonEmptyString.check(Schema.isMaxLength(8000)),
  options: Schema.Array(
    Schema.Struct({
      label,
      description: TrimmedNonEmptyString.check(Schema.isMaxLength(1000)),
    }),
  ).check(Schema.isMaxLength(12)),
  multiSelect: Schema.optional(Schema.Boolean),
});

export const ForkInboxEvidence = Schema.Struct({
  itemId: TurnItemId,
  kind: Schema.Literals(["command_execution", "file_change"]),
  at: IsoDateTime,
});
export const ForkInboxWork = Schema.Struct({
  ...ForkInboxEvidence.fields,
  runId: Schema.optional(RunId),
  summary: label,
  driver: ProviderDriverKind,
});

export const ForkInboxReplacement = Schema.Struct({
  ...ForkInboxQuestion.fields,
  due: Schema.optional(Schema.NullOr(ForkBotReportedDue)),
});

export const ForkInboxUpdate = Schema.Struct({
  requestId: RuntimeRequestId,
  revision: PositiveInt,
  work: Schema.optional(Schema.Struct({ itemId: TurnItemId, summary: label })),
  replacement: Schema.optional(ForkInboxReplacement),
  withdrawReason: Schema.optional(TrimmedNonEmptyString.check(Schema.isMaxLength(1000))),
});

export const ForkInboxCommand = Schema.Struct({
  type: Schema.Literal("fork.inbox.record"),
  commandId: CommandId,
  threadId: ThreadId,
  session: TrimmedNonEmptyString,
  change: Schema.Union([
    Schema.Struct({
      type: Schema.Literal("ask"),
      clientRequestId: Schema.optional(
        Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(120)),
      ),
      questions: Schema.Array(ForkInboxQuestion).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(8),
      ),
    }),
    Schema.Struct({ type: Schema.Literal("update"), ...ForkInboxUpdate.fields }),
  ]),
});
export type ForkInboxCommand = typeof ForkInboxCommand.Type;

export const forkInboxRequestId = (commandId: CommandId, index: number) =>
  RuntimeRequestId.make(`fork:inbox:${commandId}:${index}`);

export function forkInboxHistory(item: import("./orchestrationV2.ts").OrchestrationV2TurnItem) {
  if (item.type !== "user_input_request") return undefined;
  const q = item.questions[0];
  if (!q?.forkRevision) return undefined;
  const answer = item.questionAnswer?.answers[q.id];
  const text = typeof answer === "string" ? answer : Array.isArray(answer) ? answer.join(", ") : "";
  const topic = forkInboxTopic(item);
  const header = q.header.trim();
  return {
    work: item.forkWork,
    author: q.forkAuthor,
    version: q.forkRevision,
    resolvedBy: item.forkResolvedBy,
    topic: topic === q.question ? undefined : topic,
    detailTitle:
      topic && topic !== q.question
        ? q.question
        : header && header !== q.question && !genericTopic.test(header)
          ? header
          : undefined,
    revisions: (item.forkPriorQuestions ?? []).map((previous) => ({
      id: previous.id,
      version: previous.forkRevision,
      author: previous.forkAuthor,
      lines: [
        previous.question,
        previous.forkContext ?? "",
        ...previous.options.map((o) => o.label + " · " + o.description),
      ],
    })),
    question: q.question,
    context: q.forkContext ?? "",
    options: q.options.map((option) => option.label + " · " + option.description),
    answer: text,
    reason: item.status === "cancelled" ? item.title : null,
  };
}

// Keep a delivery visible when its original question is outside the loaded page.
export function forkInboxAnswerVisibleOnCard(
  runs: ReadonlyMap<string, string | null>,
  id: string,
  runId: string | null,
) {
  const origin = runs.get(id);
  return origin === runId || (origin !== undefined && id.startsWith("async-answer:fork:inbox:"));
}

const genericTopic = /^(question|decision|option|answer)(\s+\d+)?$/i;

export function forkInboxTopic(item: import("./orchestrationV2.ts").OrchestrationV2TurnItem) {
  if (item.type !== "user_input_request") return undefined;
  const q = item.questions[0];
  if (!q?.forkRevision || !item.questionAnswer) return undefined;
  const topic = q.header.trim();
  return topic && !genericTopic.test(topic) && topic.length < q.question.length
    ? topic
    : q.question;
}
