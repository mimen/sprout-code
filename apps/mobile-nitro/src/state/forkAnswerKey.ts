import {
  userInputDraftKey,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import type { ScopedThreadRef } from "@t3tools/contracts";

export const answerDraftPrefix = (ref: ScopedThreadRef) =>
  "inbox:" + JSON.stringify([ref.environmentId, ref.threadId]) + ":";

// Reported tasks are absent from the runtime's list of pending requests.
export function answerDraftKey(ref: ScopedThreadRef, request: ThreadPendingUserInput) {
  const key = userInputDraftKey(ref.environmentId, ref.threadId, request.requestId);
  return request.requestId.startsWith("bot-item:") ? "reported:" + key : key;
}
