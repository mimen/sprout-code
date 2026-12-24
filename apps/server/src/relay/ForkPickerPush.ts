import { type MessageId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ThreadShell } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

import {
  type ForkBotRunTrigger,
  forkBotRunTrigger,
} from "../orchestration-v2/ForkBotHubReporter.ts";
import type * as ThreadManagement from "../orchestration-v2/ThreadManagementService.ts";

import { CHIEF_OF_STAFF_THREAD_ID } from "../orchestration-v2/ForkBotsShell.ts";

/**
 * Fork: the one rule for which question pickers buzz the phone. Only a picker the Chief of staff
 * opened on its own (a schedule or another bot started the run, not the user) pushes; every other
 * picker waits in T3. An unknown trigger pushes, so a failed lookup never loses an urgent ask.
 */
const forkPickerPushes = (input: {
  readonly threadId: string;
  readonly trigger: ForkBotRunTrigger | null;
}) =>
  input.threadId === CHIEF_OF_STAFF_THREAD_ID &&
  input.trigger !== "user" &&
  input.trigger !== "here";

type PickerThread = Pick<
  OrchestrationV2ThreadShell,
  "id" | "activeRunId" | "pendingRuntimeRequest"
>;

const isPicker = (thread: PickerThread) =>
  thread.pendingRuntimeRequest?.kind === "user_input" &&
  thread.pendingRuntimeRequest.userOnly !== true;

const runTrigger = Effect.fn("ForkPickerPush.runTrigger")(
  function* (threads: ThreadManagement.ThreadManagementService["Service"], thread: PickerThread) {
    // An Inbox question can outlive its run and remain open during unrelated turns.
    let runId = thread.activeRunId;
    const requestId = thread.pendingRuntimeRequest?.id;
    if (requestId?.startsWith("fork:inbox:")) {
      const { item } = yield* threads.getTurnItem({
        threadId: thread.id,
        itemId: TurnItemId.make("item:" + requestId),
      });
      if (item?.type !== "user_input_request" || item.requestId !== requestId) return null;
      runId = item.runId;
    }
    if (runId === null) return null;
    const { runs } = yield* threads.getThreadRecords(thread.id, ["runs"], {
      runIds: [runId],
    });
    const messageId: MessageId | undefined = runs[0]?.userMessageId;
    if (messageId === undefined) return null;
    const message = (yield* threads.getMessagesById(thread.id, [messageId])).get(messageId);
    return message === undefined ? null : forkBotRunTrigger(message);
  },
  Effect.orElseSucceed(() => null),
);

/** Drops the waiting state of a picker that should not push, so the relay never sees it. */
export const forkGatePickerPush = Effect.fnUntraced(function* <
  S extends { readonly state: { readonly phase: string } | null },
>(
  threads: ThreadManagement.ThreadManagementService["Service"],
  thread: PickerThread | null,
  snapshot: S,
) {
  if (thread === null || snapshot.state?.phase !== "waiting_for_input" || !isPicker(thread)) {
    return snapshot;
  }
  const trigger =
    thread.id === CHIEF_OF_STAFF_THREAD_ID ? yield* runTrigger(threads, thread) : null;
  return forkPickerPushes({ threadId: thread.id, trigger })
    ? snapshot
    : { ...snapshot, state: null };
});
