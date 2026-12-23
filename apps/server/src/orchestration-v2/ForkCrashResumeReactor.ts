import {
  CommandId,
  MessageId,
  RunId,
  type OrchestrationV2ProviderTurn,
  type OrchestrationV2Run,
  type OrchestrationV2RuntimeRequest,
  type OrchestrationV2TurnItem,
  type ThreadId,
} from "@t3tools/contracts";
import { PROVIDER_PROCESS_EXIT_CODES } from "@t3tools/provider-core/server/failure";
import { makeDrainableWorker } from "@t3tools/shared/DrainableWorker";
import { resolveProjectSettings } from "@t3tools/shared/projectSettings";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import { isRestartContinuationDisabled } from "../forkLiveTurnGuard.ts";
import { forkParked, withoutParentSpan } from "../serverActivation.ts";
import * as ServerSettings from "../serverSettings.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import { restartContinuationBlockReason } from "./RestartBackgroundNote.ts";
import { restartStopRequested } from "./RestartContinuation.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

const MAX_RESUMES = 3;
/** Long enough for the run's own cleanup, and for upstream's wake for lost background work. */
const FIRST_RESUME_MS = 5_000;
/** One bad kill can end every agent at once, and starting them together would swamp the machine. */
const BETWEEN_RESUMES_MS = 1_500;

const MESSAGE_PREFIX = "message:fork-crash-resume:";
const RESUME_MESSAGE = /^message:fork-crash-resume:(\d+):(.+)$/;

const resumeMessageId = (originRunId: RunId, attempt: number) =>
  MessageId.make(`${MESSAGE_PREFIX}${attempt}:${originRunId}`);

/** Which run crashed first, and how often its work has been resumed since. */
export function crashResumeSource(run: Pick<OrchestrationV2Run, "id" | "userMessageId">): {
  readonly originRunId: RunId;
  readonly resumes: number;
} {
  const match = RESUME_MESSAGE.exec(run.userMessageId);
  return match === null
    ? { originRunId: run.id, resumes: 0 }
    : { originRunId: RunId.make(match[2]!), resumes: Number(match[1]) };
}

/** Whether the run failed because its agent's process went away, rather than for something it said. */
export function isAgentCrash(turnItems: ReadonlyArray<OrchestrationV2TurnItem>, runId: RunId) {
  let latest: Extract<OrchestrationV2TurnItem, { type: "error" }> | undefined;
  for (const item of turnItems) {
    if (item.runId !== runId || item.type !== "error") continue;
    if (latest === undefined || item.ordinal >= latest.ordinal) latest = item;
  }
  if (latest === undefined) return false;
  const { failure } = latest;
  if (failure.code !== null) return PROVIDER_PROCESS_EXIT_CODES.has(failure.code);
  // An ACP agent whose connection closed under it has no code. A network fault always has one.
  return failure.class === "transport_error" && failure.retryable !== false;
}

/** A request this close to the run's end was closed by the crash, not answered or dismissed. */
const CLOSED_BY_CRASH_MS = 5_000;

/** Whether the run was waiting for an approval or an answer when its agent died. */
function wasWaitingForUser(
  run: OrchestrationV2Run,
  providerTurns: ReadonlyArray<OrchestrationV2ProviderTurn>,
  requests: ReadonlyArray<OrchestrationV2RuntimeRequest>,
) {
  const turnIds = new Set(
    providerTurns
      .filter((turn) => turn.runAttemptId === run.activeAttemptId)
      .map((turn) => turn.id),
  );
  const endedAt = DateTime.toEpochMillis(run.completedAt ?? run.requestedAt);
  return requests.some(
    (request) =>
      request.providerTurnId !== null &&
      turnIds.has(request.providerTurnId) &&
      request.kind !== "dynamic_tool_call" &&
      request.kind !== "auth_refresh" &&
      request.responseCapability.type !== "message" &&
      request.status !== "resolved" &&
      (request.resolvedAt === null ||
        Math.abs(DateTime.toEpochMillis(request.resolvedAt) - endedAt) <= CLOSED_BY_CRASH_MS),
  );
}

const isUnderWay = (run: OrchestrationV2Run) =>
  run.status === "queued" ||
  run.status === "preparing" ||
  run.status === "starting" ||
  run.status === "running" ||
  run.status === "waiting";

const resumePrompt = (attempt: number) =>
  `The agent's process stopped unexpectedly, and T3 Code started it again (${attempt} of ${MAX_RESUMES}). Continue where you left off. A command or other action from the last turn may have finished or may still be running. Before you repeat one that changes state, confirm it did not take effect and is not still running; if you cannot tell, say so instead of repeating it.`;

/**
 * Fork: a run whose agent process died carries on by itself, up to three times. Stop, Settle,
 * Snooze, Archive and an open question all keep it down, as they do after a server restart.
 */
export class ForkCrashResumeReactor extends Context.Service<
  ForkCrashResumeReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly drain: Effect.Effect<void>;
  }
>()("t3/orchestration-v2/ForkCrashResumeReactor") {}

export const layer = Layer.effect(
  ForkCrashResumeReactor,
  Effect.gen(function* () {
    const orchestrator = yield* Orchestrator.OrchestratorV2;
    const projections = yield* ProjectionStore.ProjectionStoreV2;
    const threads = yield* ThreadManagementService.ThreadManagementService;
    const settings = yield* ServerSettings.ServerSettingsService;
    const serverConfig = Option.getOrUndefined(
      yield* Effect.serviceOption(ServerConfig.ServerConfig),
    );

    /** The crashed run and its next attempt, or why it stays down. */
    const plan = Effect.fn("ForkCrashResumeReactor.plan")(function* (
      threadId: ThreadId,
      runId: RunId,
    ) {
      const projection = yield* projections.getThreadRecords(
        threadId,
        ["runs", "turnItems", "runtimeRequests", "providerTurns"],
        { turnItemRunIds: [runId], turnItemTypes: ["error", "secret_request"] },
      );
      const { thread, runs, turnItems } = projection;
      const run = runs.find((candidate) => candidate.id === runId);
      if (run === undefined || run.status !== "failed") return "not-failed";
      if (!isAgentCrash(turnItems, runId)) return "not-a-crash";
      // Whoever delegated the work hears that it failed, and decides.
      if (thread.lineage.relationshipToParent === "subagent") return "delegated";
      if (thread.providerInstanceId !== run.providerInstanceId) return "provider-changed";
      if (runs.some((other) => other.ordinal > run.ordinal || isUnderWay(other)))
        return "newer-run";
      const { originRunId, resumes } = crashResumeSource(run);
      if (resumes >= MAX_RESUMES) return "limit";
      const blocked = restartContinuationBlockReason(projection, run, yield* DateTime.now, true);
      if (blocked !== undefined) return blocked;
      if (wasWaitingForUser(run, projection.providerTurns, projection.runtimeRequests))
        return "runtime-request";
      if (yield* restartStopRequested(projections.getThreadRecords, thread, run))
        return "stop-requested";
      const current = yield* settings.getSettings;
      if (
        !resolveProjectSettings(current, thread.projectId).settings.continueThreadsAfterServerUpdate
      )
        return "disabled";
      return { run, originRunId, attempt: resumes + 1 };
    });

    const logged = (threadId: ThreadId, runId: RunId) =>
      Effect.catchCause((cause: Cause.Cause<unknown>) =>
        Cause.hasInterruptsOnly(cause)
          ? Effect.void
          : Effect.logWarning("crash resume failed", {
              threadId,
              runId,
              cause: Cause.pretty(cause),
            }),
      );

    const resume = Effect.fn("ForkCrashResumeReactor.resume")(function* (
      threadId: ThreadId,
      runId: RunId,
    ) {
      // The user may have stopped, settled or written to the thread while it waited its turn.
      const next = yield* plan(threadId, runId);
      if (typeof next === "string")
        return yield* Effect.logInfo("crash resume skipped", { threadId, runId, reason: next });
      const { run, originRunId, attempt } = next;
      const messageId = resumeMessageId(originRunId, attempt);
      const text = resumePrompt(attempt);
      yield* threads.dispatch({
        type: "message.dispatch",
        commandId: CommandId.make(`command:${messageId}`),
        threadId,
        messageId,
        text,
        notification: {
          source: { kind: "system" },
          outcome: "updated",
          summary: `The agent stopped unexpectedly, so T3 Code resumed it (${attempt} of ${MAX_RESUMES})`,
          detail: text,
        },
        attachments: [],
        modelSelection: run.modelSelection,
        dispatchMode: { type: "queue_after_active" },
        createdBy: "agent",
        creationSource: "server",
      });
    });

    let scope: Scope.Scope | undefined;
    let nextSlotMs = 0;
    /** One failed run is reported more than once, and must take only one place in the queue. */
    const queued = new Set<RunId>();
    const worker = yield* makeDrainableWorker(
      ({ threadId, runId }: { readonly threadId: ThreadId; readonly runId: RunId }) =>
        Effect.gen(function* () {
          if (scope === undefined || isRestartContinuationDisabled(serverConfig)) return;
          if (queued.has(runId)) return;
          if (typeof (yield* plan(threadId, runId)) === "string") return;
          queued.add(runId);
          const now = yield* Clock.currentTimeMillis;
          const slot = Math.max(now + FIRST_RESUME_MS, nextSlotMs);
          nextSlotMs = slot + BETWEEN_RESUMES_MS;
          yield* Effect.forkIn(
            withoutParentSpan(
              Effect.sleep(Duration.millis(slot - now)).pipe(
                Effect.andThen(resume(threadId, runId)),
                logged(threadId, runId),
                Effect.ensuring(Effect.sync(() => queued.delete(runId))),
              ),
            ),
            scope,
          );
        }).pipe(logged(threadId, runId)),
    );

    return ForkCrashResumeReactor.of({
      drain: worker.drain,
      start: Effect.fn("ForkCrashResumeReactor.start")(function* () {
        scope = yield* Effect.scope;
        yield* forkParked(
          Stream.runForEach(orchestrator.streamDomainEvents, (event) =>
            event.type === "run.updated" && event.payload.status === "failed"
              ? worker.enqueue({ threadId: event.threadId, runId: event.payload.id })
              : Effect.void,
          ).pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("crash resume event stream failed", { cause }),
            ),
          ),
        );
      }),
    });
  }),
);
