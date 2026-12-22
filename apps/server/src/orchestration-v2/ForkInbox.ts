import {
  forkInboxRequestId,
  isForkHereCommand,
  CommandId,
  canonicalJsonDigest,
  type ThreadId,
  forkBotResolution,
  type ForkBotItem,
  resolveForkBotItems,
  type OrchestrationV2Command,
  type OrchestrationV2ConversationMessage,
  type OrchestrationV2ThreadProjection,
  NodeId,
  type RunId,
  TurnItemId,
  type ForkInboxSnooze,
  type ForkInboxCommand,
  type ForkInboxQuestion,
  type OrchestrationV2DomainEvent,
  type OrchestrationV2ExecutionNode,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2TurnItem,
  type OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import { CHIEF_OF_STAFF_THREAD_ID, isForkAgentSentMessage } from "./ForkBotsShell.ts";
import { duplicateInboxQuestion } from "./ForkInboxDecisions.ts";
import { taskGate } from "./ForkTaskGate.ts";
import type { ProviderSessionManagerV2Shape } from "./ProviderSessionManager.ts";
import type { ProjectionStoreV2Shape } from "./ProjectionStore.ts";

const activeSnooze = (until: string | null | undefined, nowMs: number) =>
  until && Date.parse(until) > nowMs ? until : undefined;

const stripRecommendedSuffix = (title: string) => title.replace(/\s*\(recommended\)[.!]?$/i, "");

const inheritsTaskTitle = (prior: string, next: string) =>
  prior === next ||
  (stripRecommendedSuffix(prior) !== prior && stripRecommendedSuffix(prior) === next);

// Answers are keyed by question id. Changing it on revision rejects stale submissions
// even on clients that predate the Inbox.
const question = Effect.fn("ForkInbox.question")(function* (
  input: typeof ForkInboxQuestion.Type,
  revision: number,
  gate: ReturnType<typeof taskGate>,
  previous?: {
    readonly title: string;
    readonly task?: boolean | undefined;
    readonly manualAuth?: boolean | undefined;
    readonly claim?: string | undefined;
  },
) {
  const {
    context,
    signInInstanceId,
    reportItemId,
    task = previous?.task ?? false,
    manualAuth = task && previous?.manualAuth,
    commitment,
    preparedAction,
    ...fields
  } = input;
  if (preparedAction && !manualAuth)
    return yield* Effect.fail("A prepared command requires manualAuth:true and task:true.");
  if (
    preparedAction?.expiresAt &&
    Date.parse(preparedAction.expiresAt) <= DateTime.toEpochMillis(yield* DateTime.now)
  )
    return yield* Effect.fail("Prepare a fresh action. This one has expired.");
  if (manualAuth && !task) return yield* Effect.fail("Manual authentication requires a task.");
  if (task && (input.options.length || input.multiSelect || signInInstanceId)) {
    return yield* Effect.fail(
      "A task requires empty options, no multi-select and no provider sign-in.",
    );
  }
  const inherited =
    previous?.task && !previous.manualAuth && inheritsTaskTitle(previous.title, input.question);
  const claim =
    task && !inherited && (!manualAuth || commitment)
      ? yield* gate.claim(input.question, commitment)
      : undefined;
  return {
    ...fields,
    ...(claim
      ? { forkTaskClaim: claim }
      : inherited && task && !manualAuth && previous.claim
        ? { forkTaskClaim: previous.claim }
        : {}),
    ...(preparedAction ? { forkPreparedAction: preparedAction } : {}),
    ...(manualAuth ? { forkManualAuth: true } : {}),
    ...(task ? { forkTask: true, allowCustomAnswer: true } : {}),
    ...(reportItemId ? { forkReportItemId: reportItemId } : {}),
    ...(signInInstanceId ? { forkSignInInstanceId: signInInstanceId } : {}),
    id: `decision-${revision}`,
    forkContext: context,
    forkRevision: revision,
  };
});

// Snoozing changes presentation only. The original request and its revision stay answerable.
export const snoozeInbox = Effect.fn("ForkInbox.snooze")(function* (
  command: ForkInboxSnooze,
  store: Pick<ProjectionStoreV2Shape, "getRuntimeResponseContext">,
) {
  const { threadId, requestId, revision, snoozedUntil } = command;
  const { node, item, request } = yield* store.getRuntimeResponseContext(threadId, requestId);
  if (
    !node ||
    node.threadId !== threadId ||
    request?.status !== "pending" ||
    request.responseCapability.type !== "message" ||
    item?.type !== "user_input_request" ||
    item.threadId !== threadId ||
    item.requestId !== requestId ||
    !requestId.startsWith("fork:inbox:") ||
    item.questions.length !== 1 ||
    item.questions[0]?.forkRevision !== revision
  )
    return yield* Effect.fail("This question changed or closed. Check the current revision.");
  const now = yield* DateTime.now;
  const until = activeSnooze(snoozedUntil, DateTime.toEpochMillis(now));
  const { forkSnoozedUntil: _cleared, ...questionRest } = item.questions[0];
  return {
    type: "turn-item.updated" as const,
    threadId,
    nodeId: node.id,
    ...(node.runId ? { runId: node.runId } : {}),
    occurredAt: now,
    payload: {
      ...item,
      questions: [until ? { ...questionRest, forkSnoozedUntil: until } : questionRest],
      updatedAt: now,
    },
  };
});

type Ask = Extract<ForkInboxCommand["change"], { type: "ask" }>;

// Key each question as if submitted alone. Reordering or retrying a subset must
// preserve the original request, including its revisions and terminal state.
export function inboxRequestIds(threadId: ThreadId, commandId: CommandId, ask: Ask) {
  const counts = new Map<string, number>();
  return ask.questions.map((q, index) => {
    if (!ask.clientRequestId) return forkInboxRequestId(commandId, index);
    const id = CommandId.make(
      "fork:ask:" +
        canonicalJsonDigest([threadId, ask.clientRequestId, { type: "ask", questions: [q] }]),
    );
    const occurrence = counts.get(id) ?? 0;
    counts.set(id, occurrence + 1);
    return forkInboxRequestId(id, occurrence);
  });
}

// Keep command text and output out of the Inbox. A successful exit only
// establishes the command result. The relation to the decision is the agent's.
export function inboxEvidence(
  question: OrchestrationV2TurnItem,
  work: OrchestrationV2TurnItem | null,
) {
  if (
    question.type !== "user_input_request" ||
    !question.requestId.startsWith("fork:inbox:") ||
    !question.questions[0]?.forkRevision ||
    question.status !== "completed" ||
    !question.completedAt ||
    question.questionAnswer?.requestId !== question.requestId ||
    !work ||
    work.threadId !== question.threadId ||
    work.status !== "completed" ||
    !work.startedAt ||
    !work.completedAt ||
    DateTime.toEpochMillis(work.completedAt) < DateTime.toEpochMillis(work.startedAt) ||
    DateTime.toEpochMillis(work.startedAt) <= DateTime.toEpochMillis(question.completedAt) ||
    (work.type !== "file_change" &&
      !(
        work.type === "command_execution" &&
        work.exitCode === 0 &&
        !work.outputIndicatesFailure &&
        !work.monitor
      ))
  )
    return undefined;
  return { itemId: work.id, kind: work.type, at: DateTime.formatIso(work.completedAt) };
}

const CONTINUATION_NOTIFICATION_KINDS = new Set([
  "background_task",
  "subagent",
  "delegated_task",
  "command",
]);

function isHumanCheckInMessage(message: OrchestrationV2ConversationMessage): boolean {
  return (
    message.createdBy === "user" &&
    !message.scheduledTaskId &&
    !isForkAgentSentMessage(message) &&
    !message.notification &&
    !message.idleCompaction &&
    !message.id.startsWith("async-answer:") &&
    !message.id.startsWith("approval-feedback:")
  );
}

function continuationWakeSource(messages: ReadonlyArray<OrchestrationV2ConversationMessage>): {
  readonly isContinuation: boolean;
  readonly sourceRunId?: RunId | undefined;
} {
  if (!messages.length) return { isContinuation: false };
  const sorted = messages.toSorted(
    (left, right) =>
      DateTime.toEpochMillis(left.createdAt) - DateTime.toEpochMillis(right.createdAt),
  );
  const trigger = sorted[0];
  if (
    !trigger?.notification ||
    trigger.scheduledTaskId ||
    trigger.idleCompaction ||
    trigger.id.startsWith("async-answer:") ||
    trigger.id.startsWith("approval-feedback:") ||
    !CONTINUATION_NOTIFICATION_KINDS.has(trigger.notification.source.kind)
  ) {
    return { isContinuation: false };
  }
  return { isContinuation: true, sourceRunId: trigger.notification.sourceRunId };
}

export const recordInbox = Effect.fn("ForkInbox.record")(function* (
  command: ForkInboxCommand,
  store: Pick<
    ProjectionStoreV2Shape,
    | "pendingReportItems"
    | "getTurnItem"
    | "getThreadRecords"
    | "getThread"
    | "getRunningTurnContext"
    | "getRuntimeResponseContext"
    | "getNextTurnItemOrdinal"
  >,
  sessions: Pick<ProviderSessionManagerV2Shape, "ownsMcpCredential">,
) {
  const { threadId, change } = command;
  const { run, providerThread, providerTurn } = yield* store.getRunningTurnContext(threadId);
  if (
    !run?.rootNodeId ||
    !providerTurn ||
    !providerThread?.providerSessionId ||
    !(yield* sessions.ownsMcpCredential(
      providerThread.providerSessionId,
      threadId,
      command.session,
    ))
  ) {
    return yield* Effect.fail("The requesting session is no longer running.");
  }
  const now = yield* DateTime.now;
  const events: Omit<OrchestrationV2DomainEvent, "id">[] = [];
  const forkAuthor = { driver: providerThread.driver, at: DateTime.formatIso(now) };
  function record(
    node: OrchestrationV2ExecutionNode,
    request: OrchestrationV2RuntimeRequest,
    item: OrchestrationV2TurnItem,
  ) {
    const base = {
      threadId,
      nodeId: node.id,
      ...(node.runId ? { runId: node.runId } : {}),
      occurredAt: now,
    };
    events.push(
      { ...base, type: "node.updated", payload: node },
      { ...base, type: "turn-item.updated", payload: item },
      { ...base, type: "runtime-request.updated", payload: request },
    );
  }
  if (change.type === "update") {
    const { request, node, item } = yield* store.getRuntimeResponseContext(
      threadId,
      change.requestId,
    );
    if (change.work) {
      if (
        change.replacement ||
        change.withdrawReason ||
        item?.type !== "user_input_request" ||
        item.threadId !== threadId ||
        item.requestId !== change.requestId ||
        item.questions[0]?.forkRevision !== change.revision ||
        item.forkWork
      )
        return yield* Effect.fail(
          "Link work once to the answered revision, separately from edits.",
        );
      const work = yield* store.getTurnItem({ threadId, itemId: change.work.itemId });
      const evidence = inboxEvidence(item, work);
      if (!evidence || work?.runId !== run.id || work.providerThreadId !== providerThread.id)
        return yield* Effect.fail(
          "Choose completed work from this run that started after the answer.",
        );
      events.push({
        type: "turn-item.updated",
        threadId,
        ...(item.nodeId ? { nodeId: item.nodeId } : {}),
        ...(item.runId ? { runId: item.runId } : {}),
        occurredAt: now,
        payload: {
          ...item,
          forkWork: {
            ...evidence,
            runId: run.id,
            driver: providerThread.driver,
            summary: change.work.summary,
          },
          updatedAt: now,
        },
      });
      return events;
    }
    if (
      !node ||
      node.threadId !== threadId ||
      request?.status !== "pending" ||
      request.responseCapability.type !== "message" ||
      item?.type !== "user_input_request" ||
      item.requestId !== change.requestId ||
      !item.requestId.startsWith("fork:inbox:") ||
      item.questions[0]?.forkRevision !== change.revision
    ) {
      return yield* Effect.fail("Question changed or closed. List open requests before updating.");
    }
    if (change.replacement && !change.withdrawReason) {
      const previous = item.questions[0];
      const thread = yield* store.getThread(threadId);
      const gate = taskGate(store, thread);
      if (
        change.replacement.reportItemId &&
        previous.forkReportItemId &&
        change.replacement.reportItemId !== previous.forkReportItemId
      )
        return yield* Effect.fail(
          "A revision cannot change which report item the question replaces.",
        );
      const backfilledId =
        !previous.forkReportItemId && change.replacement.reportItemId
          ? change.replacement.reportItemId
          : undefined;
      let backfilledItem: ForkBotItem | undefined;
      if (backfilledId) {
        const pending = yield* store.pendingReportItems(threadId);
        if (pending.has(backfilledId)) {
          return yield* Effect.fail("Use each open report item once in its own bot thread.");
        }
        backfilledItem = thread.botReport?.items?.find((entry) => entry.id === backfilledId);
        if (backfilledItem) {
          const botReport = resolveForkBotItems(
            thread.botReport,
            [forkBotResolution(backfilledItem)],
            now,
          );
          if (botReport) {
            events.push({
              type: "thread.bot-set",
              threadId,
              providerInstanceId: thread.providerInstanceId,
              occurredAt: now,
              payload: { ...thread, botReport },
            });
          }
        }
      }
      const nowMs = DateTime.toEpochMillis(now);
      const { due: replacementDue, ...replacementFields } = change.replacement;
      const reportItemId = previous.forkReportItemId ?? backfilledId;
      const snoozedUntil = activeSnooze(previous.forkSnoozedUntil, nowMs);
      const reportDue =
        replacementDue !== undefined
          ? (replacementDue ?? undefined)
          : (previous.forkReportDue ?? backfilledItem?.due);
      events.push({
        type: "turn-item.updated",
        threadId,
        nodeId: node.id,
        ...(node.runId ? { runId: node.runId } : {}),
        occurredAt: now,
        payload: {
          ...item,
          forkPriorQuestions: [...(item.forkPriorQuestions ?? []), item.questions[0]],
          questions: [
            {
              ...(yield* question(replacementFields, change.revision + 1, gate, {
                title: previous.question,
                task: previous.forkTask,
                manualAuth: previous.forkManualAuth,
                claim: previous.forkTaskClaim,
              })),
              forkAuthor,
              ...(reportItemId ? { forkReportItemId: reportItemId } : {}),
              ...(snoozedUntil ? { forkSnoozedUntil: snoozedUntil } : {}),
              ...(reportDue ? { forkReportDue: reportDue } : {}),
            },
          ],
          updatedAt: now,
        },
      });
    } else if (change.withdrawReason && !change.replacement) {
      record(
        { ...node, status: "cancelled", completedAt: now },
        { ...request, status: "cancelled", resolvedAt: now },
        {
          ...item,
          status: "cancelled",
          title: change.withdrawReason,
          forkResolvedBy: "agent",
          updatedAt: now,
          completedAt: now,
        },
      );
    } else return yield* Effect.fail("Supply a replacement or withdrawal reason.");
    return events;
  }

  const promoted = new Map<string, ForkBotItem>();
  const ids = inboxRequestIds(threadId, command.commandId, change);
  const fresh = [];
  for (const [index, input] of change.questions.entries()) {
    const requestId = ids[index]!;
    if (
      change.clientRequestId &&
      (yield* store.getRuntimeResponseContext(threadId, requestId)).request
    )
      continue;
    fresh.push({ input, requestId });
  }
  if (!fresh.length) return events;
  const keys = fresh.flatMap(({ input: q }) => (q.reportItemId ? [q.reportItemId] : []));
  const thread = yield* store.getThread(threadId);
  const gate = taskGate(store, thread);
  let checkingIn = false;
  if (thread.botId) {
    const loadUserMessages = (runId: RunId) =>
      store
        .getThreadRecords(threadId, ["messages"], {
          messageRunIds: [runId],
          messageRoles: ["user"],
        })
        .pipe(Effect.map((records) => records.messages));

    let messages = yield* loadUserMessages(run.id);
    let human = messages.filter(isHumanCheckInMessage);
    if (!human.length) {
      let continuation = continuationWakeSource(messages);
      if (continuation.isContinuation) {
        const { runs } = yield* store.getThreadRecords(threadId, ["runs"]);
        const prior = runs
          .filter(
            (candidate) => candidate.status !== "rolled_back" && candidate.ordinal < run.ordinal,
          )
          .toSorted((left, right) => right.ordinal - left.ordinal);
        const byId = new Map(prior.map((candidate) => [candidate.id, candidate]));
        const visited = new Set<RunId>([run.id]);
        let currentOrdinal = run.ordinal;
        while (continuation.isContinuation) {
          const next =
            continuation.sourceRunId !== undefined
              ? byId.get(continuation.sourceRunId)
              : prior.find((candidate) => candidate.ordinal < currentOrdinal);
          if (!next || visited.has(next.id)) break;
          visited.add(next.id);
          currentOrdinal = next.ordinal;
          messages = yield* loadUserMessages(next.id);
          human = messages.filter(isHumanCheckInMessage);
          if (human.length) break;
          continuation = continuationWakeSource(messages);
        }
      }
    }
    checkingIn = human.some((m) => isForkHereCommand(m.text));
    if (
      !human.length &&
      threadId !== CHIEF_OF_STAFF_THREAD_ID &&
      !fresh.every(
        ({ input }) => input.task && !input.manualAuth && input.commitment && !input.reportItemId,
      )
    )
      return yield* Effect.fail(
        "Keep routine bot decisions in t3_bot_status until a human check-in.",
      );
  }
  if (keys.length) {
    const pending = yield* store.pendingReportItems(threadId);
    for (const id of keys) {
      const item = thread.botReport?.items?.find((entry) => entry.id === id);
      if (!thread.botId || !item || promoted.has(id) || pending.has(id))
        return yield* Effect.fail("Use each open report item once in its own bot thread.");
      if (item.quiet && !checkingIn)
        return yield* Effect.fail("Refresh quiet decisions during /here before presenting them.");
      promoted.set(id, item);
    }
    const botReport = resolveForkBotItems(
      thread.botReport,
      [...promoted.values()].map(forkBotResolution),
      now,
    );
    if (!botReport) return yield* Effect.fail("The reported items changed. Refresh the queue.");
    events.push({
      type: "thread.bot-set",
      threadId,
      providerInstanceId: thread.providerInstanceId,
      occurredAt: now,
      payload: { ...thread, botReport },
    });
  }
  const { turnItems } = yield* store.getThreadRecords(threadId, ["turnItems"], {
    turnItemTypes: ["user_input_request"],
  });
  const candidates = [...turnItems];
  const ordinal = yield* store.getNextTurnItemOrdinal(threadId);
  for (const [index, { input, requestId }] of fresh.entries()) {
    const source = input.reportItemId ? promoted.get(input.reportItemId) : undefined;
    const current = {
      ...(yield* question(
        input,
        1,
        gate,
        source && {
          title: source.summary,
          task: source.kind === "do",
          manualAuth: source.manualAuth,
        },
      )),
      forkAuthor,
      ...(source?.due ? { forkReportDue: source.due } : {}),
      ...(activeSnooze(source?.snoozedUntil, DateTime.toEpochMillis(now))
        ? { forkSnoozedUntil: source!.snoozedUntil! }
        : {}),
    };
    const duplicate = duplicateInboxQuestion(threadId, candidates, current);
    if (duplicate) {
      if (duplicate.ordinal >= ordinal)
        return yield* Effect.fail("Include each question only once in this batch.");
      return yield* Effect.fail(
        `Already ${duplicate.status === "waiting" ? "open" : "answered"}: ${duplicate.requestId}. Check t3_list_requests with that requestId. Revise open questions in place or explain what changed in the new context.`,
      );
    }
    const nodeId = NodeId.make(`node:${requestId}`);
    const shared = {
      threadId,
      runId: run.id,
      providerThreadId: providerThread.id,
      providerTurnId: providerTurn.id,
      nativeItemRef: null,
      startedAt: now,
      completedAt: null,
      status: "waiting" as const,
    };
    const item: OrchestrationV2TurnItem = {
      ...shared,
      id: TurnItemId.make(`item:${requestId}`),
      nodeId,
      parentItemId: null,
      ordinal: ordinal + index,
      title: null,
      updatedAt: now,
      type: "user_input_request",
      requestId,
      questions: [current],
      responseMode: "message",
    };
    candidates.push(item);
    record(
      {
        ...shared,
        id: nodeId,
        parentNodeId: run.rootNodeId,
        rootNodeId: run.rootNodeId,
        kind: "user_input_request",
        countsForRun: false,
        runtimeRequestId: requestId,
        checkpointScopeId: null,
      },
      {
        id: requestId,
        nodeId,
        providerTurnId: providerTurn.id,
        nativeRequestRef: null,
        kind: "user_input",
        status: "pending",
        responseCapability: { type: "message" },
        createdAt: now,
        resolvedAt: null,
      },
      item,
    );
  }
  return events;
});

// The bot report change and the user's message share one commit. A rejected
// dispatch leaves the queue intact, and a competing client sees the new report.
export const settleBotReply = Effect.fn("ForkInbox.settleBotReply")(function* (
  command: Extract<OrchestrationV2Command, { type: "message.dispatch" }>,
  thread: OrchestrationV2ThreadProjection["thread"],
) {
  if (
    !thread.botId ||
    !command.forkBotResolutions ||
    command.createdBy !== "user" ||
    command.senderThreadId ||
    command.linkedSender ||
    command.guestMessageId ||
    command.scheduledTaskId ||
    command.notification ||
    command.idleCompaction ||
    !command.text.trim()
  ) {
    return yield* Effect.fail(
      "Only a user reply in the original bot thread can close a queued item.",
    );
  }
  const now = yield* DateTime.now;
  const botReport = resolveForkBotItems(thread.botReport, command.forkBotResolutions, now);
  if (!botReport)
    return yield* Effect.fail(
      "A queued item changed or closed. Check the current report before replying.",
    );
  return {
    type: "thread.bot-set" as const,
    threadId: thread.id,
    providerInstanceId: thread.providerInstanceId,
    occurredAt: now,
    payload: { ...thread, botReport },
  };
});

export function inboxReplyLabel(question: OrchestrationV2UserInputQuestion, requestId: string) {
  if (!question.forkRevision) return question.question;
  const kind = question.forkSignInInstanceId
    ? "Verified sign-in"
    : question.forkTask
      ? "Task reply"
      : "Inbox answer";
  return `[${kind} · ${question.header} · v${question.forkRevision} · ${requestId}]\n${question.question}`;
}
