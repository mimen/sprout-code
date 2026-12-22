import {
  CommandId,
  FORK_BOT_INBOX_AUTO_WAKE_THRESHOLD,
  MessageId,
  ThreadId,
} from "@t3tools/contracts";
import { makeDrainableWorker } from "@t3tools/shared/DrainableWorker";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import { forkParked } from "../serverActivation.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

type InboxTask = {
  readonly kind: "deliver" | "auto-wake";
  readonly threadId: ThreadId;
};

const BUSY_RUN_STATUSES = new Set(["preparing", "starting", "running", "waiting", "queued"]);

/**
 * Fork: steers waiting inbox messages into each newly running turn, and queues one wake turn per
 * waiting batch when an idle bot's inbox reaches `FORK_BOT_INBOX_AUTO_WAKE_THRESHOLD`.
 */
export class ForkBotInboxReactor extends Context.Service<
  ForkBotInboxReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly drain: Effect.Effect<void>;
  }
>()("t3/orchestration-v2/ForkBotInboxReactor") {}

const make = Effect.gen(function* () {
  const orchestrator = yield* Orchestrator.OrchestratorV2;
  const projections = yield* ProjectionStore.ProjectionStoreV2;
  const threads = yield* ThreadManagementService.ThreadManagementService;

  const wokenAnchors = new Set<string>();
  const firstWake = (key: string) => {
    if (wokenAnchors.has(key)) return false;
    wokenAnchors.add(key);
    if (wokenAnchors.size > 1_000) wokenAnchors.delete(wokenAnchors.values().next().value!);
    return true;
  };

  const deliver = Effect.fn("ForkBotInboxReactor.deliver")(
    function* (threadId: ThreadId) {
      const { thread } = yield* projections.getThreadRecords(threadId, []);
      // Any thread's inbox: bots get messages here, and sent Comma drafts leave a note (fork: comma-drafts).
      if (thread.archivedAt !== null || thread.lineage.relationshipToParent === "subagent") return;
      for (const message of thread.botInbox ?? []) {
        // Scope deterministic ids by threadId so a child thread can never collide with its parent.
        const steered = yield* threads
          .sendToThread({
            projectId: thread.projectId,
            commandId: CommandId.make(`server:fork-bot-inbox:${threadId}:${message.messageId}`),
            threadId,
            messageId: MessageId.make(`fork-bot-inbox:${threadId}:${message.messageId}`),
            ...(message.senderThreadId === undefined
              ? {}
              : { senderThreadId: ThreadId.make(message.senderThreadId) }),
            text: message.text,
            attachments: [],
            mode: "steer",
            createdBy: "agent",
            creationSource: "mcp",
          })
          .pipe(Effect.option);
        if (steered._tag === "None") continue;
        yield* orchestrator.dispatch({
          type: "thread.bot.inbox",
          commandId: CommandId.make(
            `server:fork-bot-inbox-delivered:${threadId}:${message.messageId}`,
          ),
          threadId,
          delivered: [message.messageId],
        });
      }
    },
    (effect, threadId) =>
      effect.pipe(
        Effect.catchCauseIf(
          (cause) => !Cause.hasInterruptsOnly(cause),
          (cause) =>
            Effect.logWarning("bot inbox delivery failed", {
              threadId,
              cause: Cause.pretty(cause),
            }),
        ),
      ),
  );

  const autoWake = Effect.fn("ForkBotInboxReactor.autoWake")(
    function* (threadId: ThreadId) {
      const { thread, runs } = yield* projections.getThreadRecords(threadId, ["runs"]);
      if (
        !thread.botId ||
        thread.archivedAt !== null ||
        thread.lineage.relationshipToParent === "subagent"
      ) {
        return;
      }
      const waiting = thread.botInbox ?? [];
      if (waiting.length < FORK_BOT_INBOX_AUTO_WAKE_THRESHOLD) return;
      if (runs.some((run) => BUSY_RUN_STATUSES.has(run.status))) return;
      const anchor = waiting[0]!.messageId;
      const wakeKey = `${threadId}:${anchor}`;
      if (!firstWake(wakeKey)) return;
      const sent = yield* threads
        .sendToThread({
          projectId: thread.projectId,
          commandId: CommandId.make(`server:fork-bot-inbox-wake:${wakeKey}`),
          threadId,
          messageId: MessageId.make(`fork-bot-inbox-wake:${wakeKey}`),
          text: `[T3 Code: your bot inbox reached ${waiting.length} waiting messages. Process the queued inbox messages that arrive in this run.]`,
          attachments: [],
          mode: "queue",
          createdBy: "agent",
          creationSource: "server",
        })
        .pipe(Effect.option);
      if (sent._tag === "None") wokenAnchors.delete(wakeKey);
    },
    (effect, threadId) =>
      effect.pipe(
        Effect.catchCauseIf(
          (cause) => !Cause.hasInterruptsOnly(cause),
          (cause) =>
            Effect.logWarning("bot inbox auto-wake failed", {
              threadId,
              cause: Cause.pretty(cause),
            }),
        ),
      ),
  );

  const worker = yield* makeDrainableWorker((task: InboxTask) =>
    task.kind === "deliver" ? deliver(task.threadId) : autoWake(task.threadId),
  );
  // A running turn updates often (token usage); look at its thread once.
  // ponytail: forgets the oldest turns past the cap, so a long-lived turn could look twice.
  const seenTurns = new Set<string>();
  const firstSeen = (turnId: string) => {
    if (seenTurns.has(turnId)) return false;
    seenTurns.add(turnId);
    if (seenTurns.size > 1_000) seenTurns.delete(seenTurns.values().next().value!);
    return true;
  };

  const start: ForkBotInboxReactor["Service"]["start"] = () =>
    forkParked(
      Stream.runForEach(orchestrator.streamDomainEvents, (event) => {
        if (
          event.type === "provider-turn.updated" &&
          event.payload.status === "running" &&
          event.payload.runAttemptId !== null &&
          firstSeen(event.payload.id)
        ) {
          return worker.enqueue({ kind: "deliver", threadId: event.threadId });
        }
        if (
          event.type === "thread.bot-set" &&
          event.payload.botId != null &&
          event.payload.archivedAt === null &&
          event.payload.lineage.relationshipToParent !== "subagent" &&
          (event.payload.botInbox?.length ?? 0) >= FORK_BOT_INBOX_AUTO_WAKE_THRESHOLD
        ) {
          return worker.enqueue({ kind: "auto-wake", threadId: event.threadId });
        }
        return Effect.void;
      }).pipe(
        Effect.catchCause((cause) => Effect.logWarning("bot inbox event stream failed", { cause })),
      ),
    );

  return ForkBotInboxReactor.of({ start, drain: worker.drain });
});

export const layer = Layer.effect(ForkBotInboxReactor, make);
