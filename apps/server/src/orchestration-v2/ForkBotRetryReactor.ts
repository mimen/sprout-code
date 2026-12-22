import {
  CommandId,
  MessageId,
  RunId,
  type OrchestrationV2Run,
  type OrchestrationV2TurnItem,
  type ThreadId,
} from "@t3tools/contracts";
import { makeDrainableWorker } from "@t3tools/shared/DrainableWorker";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

import * as ServerConfig from "../config.ts";
import { isRestartContinuationDisabled } from "../forkLiveTurnGuard.ts";
import { forkParked, withoutParentSpan } from "../serverActivation.ts";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import * as ThreadManagementService from "./ThreadManagementService.ts";

/** Backoff schedule (ms) for transient 429/503 retries on bot threads: 30s, 90s, 3m. */
const FORK_BOT_TRANSIENT_RETRY_DELAYS_MS = [30_000, 90_000, 180_000] as const;

/** A usage_limit reset further out than this belongs to UsageLimitRecoveryWorker, not short backoff. */
const MAX_TRANSIENT_RESET_WAIT_MS = 5 * 60_000;
const STREAK_WINDOW_MS = 15 * 60_000;
const RESET_BUFFER_MS = 5_000;
const ORIGINAL_TEXT_MAX_CHARS = 12_000;

const BUSY_RUN_STATUSES = new Set(["preparing", "starting", "running", "waiting", "queued"]);

const TRANSIENT_ERROR_CODES = new Set([
  "api_error_429",
  "api_error_503",
  "api_error_529",
  "429",
  "503",
  "529",
  "rate_limit",
  "serverOverloaded",
  "overloaded",
  "auth_unavailable",
]);

const TRANSIENT_MESSAGE_RE =
  /\b(?:HTTP(?: status)?[: ]*(?:429|503|529)|API Error:\s*(?:429|503|529)|Request rejected \((?:429|503|529)\)|429 Too Many Requests|503\s+auth_unavailable|503 Service Unavailable|auth_unavailable|rate limit(?:ed| exceeded| reached)?)\b/i;

const MID_TURN_WORK_TYPES = new Set([
  "command_execution",
  "file_change",
  "dynamic_tool",
  "subagent",
  "user_input_request",
  "approval_request",
]);

const RETRY_MESSAGE_ID_RE = /^fork-bot-retry:(.+):(\d+)$/;

export interface TransientBotFailure {
  readonly code: string;
  readonly label: string;
  readonly resetWaitMs?: number | undefined;
}

function parseForkBotRetryMessageId(
  messageId: string,
): { readonly originRunId: RunId; readonly attempt: number } | null {
  const match = RETRY_MESSAGE_ID_RE.exec(messageId);
  if (!match) return null;
  const attempt = Number(match[2]);
  if (!Number.isSafeInteger(attempt) || attempt < 1) return null;
  return { originRunId: RunId.make(match[1]!), attempt };
}

export function classifyTransientBotFailure(
  turnItems: ReadonlyArray<OrchestrationV2TurnItem>,
  runId: RunId,
  failedAtMs: number,
): TransientBotFailure | null {
  let latestError: Extract<OrchestrationV2TurnItem, { type: "error" }> | undefined;
  for (const item of turnItems) {
    if (item.runId !== runId || item.type !== "error") continue;
    if (!latestError || item.ordinal >= latestError.ordinal) {
      latestError = item;
    }
  }
  if (!latestError) return null;
  const { failure } = latestError;
  if (failure.retryable === false) return null;

  let resetWaitMs: number | undefined;
  if (failure.resetAt != null) {
    const resetMs = Date.parse(failure.resetAt);
    if (Number.isFinite(resetMs)) {
      if (resetMs > failedAtMs + MAX_TRANSIENT_RESET_WAIT_MS) return null;
      if (resetMs > failedAtMs) {
        resetWaitMs = Math.min(MAX_TRANSIENT_RESET_WAIT_MS, resetMs - failedAtMs + RESET_BUFFER_MS);
      }
    }
  }

  const code = failure.code ?? "";
  const matched =
    TRANSIENT_ERROR_CODES.has(code) ||
    failure.class === "usage_limit" ||
    (failure.class === "provider_error" && TRANSIENT_MESSAGE_RE.test(failure.message));
  if (!matched) return null;

  const lower = `${code} ${failure.message}`.toLowerCase();
  const label =
    lower.includes("503") || lower.includes("auth_unavailable")
      ? "503 service unavailable"
      : lower.includes("529") || lower.includes("overloaded")
        ? "529 overloaded"
        : lower.includes("429") || failure.class === "usage_limit" || lower.includes("rate limit")
          ? "429 rate limit"
          : code || failure.class;

  return {
    code: code || failure.class,
    label,
    ...(resetWaitMs === undefined ? {} : { resetWaitMs }),
  };
}

function hasMidTurnSideEffects(
  turnItems: ReadonlyArray<OrchestrationV2TurnItem>,
  runId: RunId,
): boolean {
  return turnItems.some((item) => item.runId === runId && MID_TURN_WORK_TYPES.has(item.type));
}

function buildRetryPrompt(input: {
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly label: string;
  readonly midTurn: boolean;
  readonly originalText?: string | undefined;
}): string {
  const header = `[T3 Code: automatic retry ${input.attempt}/${input.maxAttempts} after transient ${input.label} on the previous run.`;
  if (input.midTurn || !input.originalText?.trim()) {
    return `${header} Continue where you left off. Check whether any earlier command or action already took effect before repeating it.]`;
  }
  const text =
    input.originalText.length > ORIGINAL_TEXT_MAX_CHARS
      ? `${input.originalText.slice(0, ORIGINAL_TEXT_MAX_CHARS)}…`
      : input.originalText;
  return `${header} Process the message below if not already handled.]\n\n${text}`;
}

function latestRunOf(runs: ReadonlyArray<OrchestrationV2Run>): OrchestrationV2Run | undefined {
  let latest: OrchestrationV2Run | undefined;
  for (const run of runs) {
    if (!latest || run.ordinal > latest.ordinal) latest = run;
  }
  return latest;
}

/**
 * Counts prior retry attempts across the contiguous failed-run streak so intervening
 * provider notifications (e.g. background_task wakes) cannot reset the retry counter to 1/N.
 */
function resolveRetryStreak(
  runs: ReadonlyArray<OrchestrationV2Run>,
  failedRun: OrchestrationV2Run,
  maxAttempts: number,
): { readonly originRunId: RunId; readonly nextAttempt: number } | null {
  const ordered = runs
    .filter((run) => run.ordinal <= failedRun.ordinal)
    .toSorted((left, right) => right.ordinal - left.ordinal);
  const streak: Array<OrchestrationV2Run> = [];
  let prevTimeMs = DateTime.toEpochMillis(failedRun.completedAt ?? failedRun.requestedAt);
  for (const run of ordered) {
    if (run.status !== "failed") break;
    const runTimeMs = DateTime.toEpochMillis(run.completedAt ?? run.requestedAt);
    if (streak.length > 0 && prevTimeMs - runTimeMs > STREAK_WINDOW_MS) break;
    streak.push(run);
    prevTimeMs = runTimeMs;
  }
  if (streak.length === 0 || streak.length >= maxAttempts * 3) return null;
  const chronological = streak.toReversed();
  const priorRetries = chronological.filter(
    (run) => parseForkBotRetryMessageId(run.userMessageId) !== null,
  ).length;
  const parsedLatest = parseForkBotRetryMessageId(failedRun.userMessageId);
  const attemptsUsed = Math.max(priorRetries, parsedLatest?.attempt ?? 0);
  const nextAttempt = attemptsUsed + 1;
  if (nextAttempt > maxAttempts) return null;
  const originRunId =
    parsedLatest?.originRunId ??
    chronological.find((run) => parseForkBotRetryMessageId(run.userMessageId) === null)?.id ??
    failedRun.id;
  return { originRunId, nextAttempt };
}

/**
 * Fork: retries bot runs that fail on transient 429/503 errors with bounded backoff,
 * cancelling if a newer run starts or the thread is archived/settled before the timer fires.
 */
export class ForkBotRetryReactor extends Context.Service<
  ForkBotRetryReactor,
  {
    readonly start: () => Effect.Effect<void, never, Scope.Scope>;
    readonly drain: Effect.Effect<void>;
  }
>()("t3/orchestration-v2/ForkBotRetryReactor") {}

export const makeLayer = (options?: { readonly delaysMs?: ReadonlyArray<number> }) =>
  Layer.effect(
    ForkBotRetryReactor,
    Effect.gen(function* () {
      const delaysMs = options?.delaysMs ?? FORK_BOT_TRANSIENT_RETRY_DELAYS_MS;
      const orchestrator = yield* Orchestrator.OrchestratorV2;
      const projections = yield* ProjectionStore.ProjectionStoreV2;
      const threads = yield* ThreadManagementService.ThreadManagementService;
      const serverConfig = Option.getOrUndefined(
        yield* Effect.serviceOption(ServerConfig.ServerConfig),
      );

      let reactorScope: Scope.Scope | undefined;
      const pending = new Map<
        ThreadId,
        { readonly runId: RunId; readonly fiber: Fiber.Fiber<void, never> }
      >();
      const scheduledRuns = new Set<string>();

      const firstScheduled = (runId: string) => {
        if (scheduledRuns.has(runId)) return false;
        scheduledRuns.add(runId);
        if (scheduledRuns.size > 1_000) {
          scheduledRuns.delete(scheduledRuns.values().next().value!);
        }
        return true;
      };

      const cancelPending = (threadId: ThreadId) => {
        const entry = pending.get(threadId);
        if (!entry) return Effect.void;
        pending.delete(threadId);
        return Fiber.interrupt(entry.fiber);
      };

      const dispatchRetry = Effect.fn("ForkBotRetryReactor.dispatchRetry")(
        function* (input: {
          readonly threadId: ThreadId;
          readonly failedRunId: RunId;
          readonly originRunId: RunId;
          readonly attempt: number;
          readonly label: string;
        }) {
          const { thread, runs, turnItems, runtimeRequests } = yield* projections.getThreadRecords(
            input.threadId,
            ["runs", "turnItems", "runtimeRequests"],
            { turnItemRunIds: [input.failedRunId] },
          );
          if (
            !thread.botId ||
            thread.archivedAt !== null ||
            thread.settledOverride === "settled" ||
            thread.lineage.relationshipToParent === "subagent"
          ) {
            return;
          }
          if (runs.some((run) => BUSY_RUN_STATUSES.has(run.status))) return;
          const latest = latestRunOf(runs);
          if (!latest || latest.id !== input.failedRunId || latest.status !== "failed") return;
          if (
            runtimeRequests.some(
              (req) => req.status === "pending" && req.responseCapability.type === "live",
            )
          ) {
            return;
          }

          const midTurn = hasMidTurnSideEffects(turnItems, input.failedRunId);
          let originalText: string | undefined;
          if (!midTurn) {
            const originRun = runs.find((run) => run.id === input.originRunId) ?? latest;
            const { messages } = yield* projections.getThreadRecords(input.threadId, ["messages"], {
              messageIds: [originRun.userMessageId],
            });
            originalText = messages.find((m) => m.id === originRun.userMessageId)?.text;
          }

          yield* threads.sendToThread({
            projectId: thread.projectId,
            commandId: CommandId.make(
              `server:fork-bot-retry:${input.originRunId}:${input.attempt}`,
            ),
            threadId: input.threadId,
            messageId: MessageId.make(`fork-bot-retry:${input.originRunId}:${input.attempt}`),
            text: buildRetryPrompt({
              attempt: input.attempt,
              maxAttempts: delaysMs.length,
              label: input.label,
              midTurn,
              originalText,
            }),
            attachments: [],
            mode: "queue",
            createdBy: "agent",
            creationSource: "server",
          });
        },
        (effect, input) =>
          effect.pipe(
            Effect.catchCause((cause) =>
              Cause.hasInterruptsOnly(cause)
                ? Effect.void
                : Effect.logWarning("bots: transient retry dispatch failed", {
                    threadId: input.threadId,
                    failedRunId: input.failedRunId,
                    attempt: input.attempt,
                    cause: Cause.pretty(cause),
                  }),
            ),
          ),
      );

      const evaluate = Effect.fn("ForkBotRetryReactor.evaluate")(
        function* (input: { readonly threadId: ThreadId; readonly run: OrchestrationV2Run }) {
          if (isRestartContinuationDisabled(serverConfig)) return;
          const scope = reactorScope;
          if (!scope) return;

          const { thread, runs, turnItems, runtimeRequests } = yield* projections.getThreadRecords(
            input.threadId,
            ["runs", "turnItems", "runtimeRequests"],
            { turnItemRunIds: [input.run.id] },
          );
          if (
            !thread.botId ||
            thread.archivedAt !== null ||
            thread.settledOverride === "settled" ||
            thread.lineage.relationshipToParent === "subagent"
          ) {
            return;
          }
          if (runs.some((run) => BUSY_RUN_STATUSES.has(run.status))) return;
          const latest = latestRunOf(runs);
          if (!latest || latest.id !== input.run.id || latest.status !== "failed") return;
          if (
            runtimeRequests.some(
              (req) => req.status === "pending" && req.responseCapability.type === "live",
            )
          ) {
            return;
          }

          const failedAtMs = DateTime.toEpochMillis(latest.completedAt ?? latest.requestedAt);
          const classified = classifyTransientBotFailure(turnItems, latest.id, failedAtMs);
          if (!classified) return;

          const streak = resolveRetryStreak(runs, latest, delaysMs.length);
          if (!streak) return;
          const { originRunId, nextAttempt } = streak;

          const baseDelayMs = delaysMs[nextAttempt - 1]!;
          const delayMs = Math.max(baseDelayMs, classified.resetWaitMs ?? 0);

          yield* cancelPending(input.threadId);
          const fiber = yield* Effect.forkIn(
            withoutParentSpan(
              Effect.sleep(Duration.millis(delayMs)).pipe(
                Effect.andThen(
                  Effect.suspend(() => {
                    if (pending.get(input.threadId)?.runId === latest.id) {
                      pending.delete(input.threadId);
                    }
                    return dispatchRetry({
                      threadId: input.threadId,
                      failedRunId: latest.id,
                      originRunId,
                      attempt: nextAttempt,
                      label: classified.label,
                    });
                  }),
                ),
              ),
            ),
            scope,
          );
          pending.set(input.threadId, { runId: latest.id, fiber });
        },
        (effect, input) =>
          effect.pipe(
            Effect.catchCauseIf(
              (cause) => !Cause.hasInterruptsOnly(cause),
              (cause) =>
                Effect.logWarning("bots: transient retry evaluation failed", {
                  threadId: input.threadId,
                  runId: input.run.id,
                  cause: Cause.pretty(cause),
                }),
            ),
          ),
      );

      const worker = yield* makeDrainableWorker(evaluate);

      const start: ForkBotRetryReactor["Service"]["start"] = Effect.fn("ForkBotRetryReactor.start")(
        function* () {
          reactorScope = yield* Effect.scope;
          yield* forkParked(
            Stream.runForEach(orchestrator.streamDomainEvents, (event) => {
              if (event.type === "run.created") {
                return cancelPending(event.threadId);
              }
              if (
                event.type === "run.updated" &&
                event.payload.status === "failed" &&
                firstScheduled(event.payload.id)
              ) {
                return worker.enqueue({ threadId: event.threadId, run: event.payload });
              }
              return Effect.void;
            }).pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning("bots: retry event stream failed", { cause }),
              ),
            ),
          );
        },
      );

      return ForkBotRetryReactor.of({ start, drain: worker.drain });
    }),
  );

export const layer = makeLayer();
