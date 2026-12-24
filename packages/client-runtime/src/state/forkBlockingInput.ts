import type { ThreadListStatusInput } from "./threadStatus.ts";

/** Callers without blocking metadata retain the server's original input status. */
export function needsUserInput(
  thread: Pick<ThreadListStatusInput, "hasPendingUserInput" | "hasBlockingUserInput">,
) {
  return thread.hasBlockingUserInput ?? thread.hasPendingUserInput;
}

/** The thread, with a question that doesn't block it left out of its input status. */
export function withBlockingInput(thread: ThreadListStatusInput): ThreadListStatusInput {
  const hasPendingUserInput = needsUserInput(thread);
  return hasPendingUserInput === thread.hasPendingUserInput
    ? thread
    : { ...thread, hasPendingUserInput };
}
