// fork: live-turn-guard
import type { ScheduledTask } from "@t3tools/contracts/scheduledTask";
import * as Cause from "effect/Cause";
import * as DateTime from "effect/DateTime";
import * as Exit from "effect/Exit";

const ONCE_RETRY_DELAY_SECONDS = 60;
const ONCE_RETRY_WINDOW_MS = 15 * 60_000;

const PERMANENT_ONCE_ERROR_RE =
  /archived|deleted|not found|does not exist|disabled|policy|invalid|unsupported|permission|unauthorized/i;

function isRetryableOnceFailure(cause: Cause.Cause<unknown>): boolean {
  const err = Cause.squash(cause);
  if (typeof err === "object" && err !== null && "_tag" in err) {
    if (err._tag === "OrchestratorThreadMovedError") {
      return "state" in err && err.state === "departing";
    }
  }
  const message =
    err instanceof Error ? err.message : typeof err === "string" ? err : String(err ?? "");
  return !PERMANENT_ONCE_ERROR_RE.test(message);
}

/**
 * Schedules a bounded retry for a one-time task whose dispatch failed transiently (or while
 * its thread was departing), without retrying permanent errors or exceeding 15 minutes past runAt.
 */
export function forkOnceRetryNextRunAt(
  task: Pick<ScheduledTask, "enabled" | "schedule">,
  completedAt: DateTime.Zoned,
  runSucceeded: boolean,
  result: Exit.Exit<unknown, unknown>,
): string | null {
  if (runSucceeded || !task.enabled || task.schedule.type !== "once") return null;
  if (result._tag !== "Failure" || !isRetryableOnceFailure(result.cause)) return null;
  const scheduledMs = Date.parse(task.schedule.runAt);
  const completedUtc = DateTime.toUtc(completedAt);
  const completedMs = DateTime.toEpochMillis(completedUtc);
  if (Number.isFinite(scheduledMs) && completedMs - scheduledMs >= ONCE_RETRY_WINDOW_MS) {
    return null;
  }
  return DateTime.formatIso(DateTime.add(completedUtc, { seconds: ONCE_RETRY_DELAY_SECONDS }));
}
