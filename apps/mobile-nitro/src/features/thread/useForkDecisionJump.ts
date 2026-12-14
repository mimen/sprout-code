import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { threadFeedActivityId } from "@t3tools/client-runtime/work-log/thread-feed";
import {
  MessageId,
  type OrchestrationV2ProjectedTurnItem,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { useEffect, useRef, useState } from "react";
import { appAtomRegistry } from "../../state/registry.ts";
import { threadEnvironment } from "../../state/threads.ts";

export function useForkDecisionJump(
  thread: ScopedThreadRef,
  routeTarget: string | undefined,
  items: readonly OrchestrationV2ProjectedTurnItem[],
  ready: boolean,
) {
  const identity = JSON.stringify([thread.environmentId, thread.threadId, routeTarget]);
  const [last, setLast] = useState(identity);
  const [target, jumpDecision] = useState(routeTarget);
  if (identity !== last) {
    setLast(identity);
    jumpDecision(routeTarget);
  }
  const row = target ? items.find(({ item }) => item.id === target) : undefined;
  const attempted = useRef<string | null>(null);
  // The runtime can load deferred work in batches before reaching the requested page.
  useEffect(() => {
    if (!target || row) {
      attempted.current = null;
      return;
    }
    if (!ready) return;
    const deferred = items.findLast(({ item }) => item.deferredWork?.deferredTurn)?.item
      .deferredWork;
    const cursor = JSON.stringify([target, items[0]?.sourceItemId, deferred?.cursor]);
    if (attempted.current === cursor) return;
    attempted.current = cursor;
    void runAtomCommand(appAtomRegistry, threadEnvironment.loadEarlierHistory, {
      environmentId: thread.environmentId,
      input: { threadId: thread.threadId, throughEntryId: target },
    });
  }, [items, ready, row, target, thread]);

  const work =
    row &&
    target !== routeTarget &&
    row.visibility === "local" &&
    row.sourceThreadId === thread.threadId &&
    (row.item.type === "command_execution" || row.item.type === "file_change")
      ? row.item
      : null;
  const decisionKey =
    row &&
    (work ||
      (row.item.type === "user_input_request" && row.item.questions[0]?.forkRevision) ||
      (target !== routeTarget &&
        row.item.type === "user_message" &&
        row.item.messageId.startsWith("async-answer:fork:inbox:")))
      ? threadFeedActivityId(row)
      : null;
  return { decisionKey, jumpDecision, revealedMessageId: work ? MessageId.make(work.id) : null };
}
