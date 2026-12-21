import {
  resolveQuestionCursor,
  type QuestionCursor,
} from "@t3tools/client-runtime/state/thread-requests";
import type { ThreadInboxExtra } from "../ForkBotQuestions";
import { useForkInbox } from "../Sidebar.forkInbox";
import { orderInbox } from "../ForkBotQuestions.logic";
import { forkBotItemDueMs, RuntimeRequestId, type ScopedThreadRef } from "@t3tools/contracts";
import { useStableCallback } from "~/hooks/useStableCallback";
import { createContext, useState } from "react";
import { forkCardChoice } from "./forkInboxCredentials";

import type { PendingUserInput } from "../../session-logic";
import { snoozedDraftUntil, snoozedQuestionUntil } from "./ForkInboxSnooze.logic";

export const ForkInboxNavigation = createContext<((id: RuntimeRequestId) => boolean) | null>(null);

export function useForkInboxCursor(
  scope: string,
  requests: readonly PendingUserInput[],
  now: string,
  cards: readonly Parameters<typeof forkCardChoice>[0][],
  thread: ScopedThreadRef | null,
) {
  const [cursor, setCursor] = useState<(QuestionCursor & { scope: string }) | null>(null);
  const time = Date.parse(now);
  const [peek, setPeek] = useState<RuntimeRequestId | null>(null);
  const { built, waits } = useForkInbox();
  const pickerDues = new Map<string, number | null>();
  const extras: { requestId: RuntimeRequestId; extra: ThreadInboxExtra }[] = [];
  if (thread) {
    const belongs = (entry: { environmentId: string; threadId: string }) =>
      entry.environmentId === thread.environmentId && entry.threadId === thread.threadId;
    for (const group of built.groups) {
      if (!group[0] || !belongs(group[0])) continue;
      for (const extra of group) {
        if (extra.kind === "picker") {
          pickerDues.set(extra.requestId, extra.due);
          continue;
        }
        if (
          extra.kind === "draft" &&
          cards.some((card) => card.type === "comma_draft" && card.id === extra.turnItemId)
        )
          continue;
        extras.push({
          requestId: RuntimeRequestId.make(
            extra.kind === "draft"
              ? "fork:comma_draft:" + extra.turnItemId
              : "fork:bot-item:" + extra.item.id,
          ),
          extra,
        });
      }
    }
    for (const wait of waits)
      if (belongs(wait)) extras.push({ requestId: wait.requestId, extra: { kind: "wait", wait } });
  }
  const ready = orderInbox(
    [
      ...requests.filter(
        (request) =>
          (request.requestId === peek &&
            cursor?.scope === scope &&
            cursor.id === peek &&
            cursor.reviewing) ||
          !snoozedQuestionUntil(request.questions[0], time),
      ),
      ...cards
        .filter((card) => card.type !== "comma_draft" || !snoozedDraftUntil(card, time))
        .map(forkCardChoice),
      ...extras,
    ],
    time,
    (entry) => {
      if ("extra" in entry) return entry.extra;
      if ("card" in entry) return { kind: entry.card.type === "comma_draft" ? "draft" : "secret" };
      const reportDue = entry.questions[0]?.forkReportDue;
      return {
        kind: "picker",
        questions: entry.questions,
        due: pickerDues.get(entry.requestId) ?? (reportDue ? forkBotItemDueMs(reportDue) : null),
      };
    },
  );
  const openRequest = useStableCallback((target: RuntimeRequestId) => {
    const pos = requests.findIndex((r) => r.requestId === target);
    if (pos < 0) return false;
    const position = Math.max(
      0,
      ready.findIndex((r) => r.requestId === target),
    );
    setPeek(snoozedQuestionUntil(requests[pos]?.questions[0], time) ? target : null);
    setCursor({ scope, id: target, index: position, reviewing: true });
    return true;
  });
  const current = cursor?.scope === scope ? cursor : null;
  const { index, id, reviewing } = resolveQuestionCursor(
    ready,
    current ?? { id: null, index: 0, reviewing: false },
  );
  if (cursor && (!current || current.id !== id || current.index !== index)) {
    setCursor(current && id ? { scope, id, index, reviewing } : null);
  }
  const move = (target: number, review: boolean) => {
    const next = ready[target];
    if (!review || next?.requestId !== peek) setPeek(null);
    if (next) setCursor({ scope, id: next.requestId, index: target, reviewing: review });
  };
  const active = reviewing ? ready[index] : null;
  return {
    sleepingItems: built.snoozed.filter(
      (entry) =>
        entry.environmentId === thread?.environmentId && entry.threadId === thread.threadId,
    ),
    sleepingDrafts: built.snoozedDrafts.filter(
      (entry) =>
        entry.environmentId === thread?.environmentId && entry.threadId === thread.threadId,
    ),
    extra: active && "extra" in active ? active.extra : null,
    extraIndex: ready.findIndex(
      (entry) =>
        "extra" in entry &&
        (entry.extra.kind === "draft" ||
          (entry.extra.kind === "item" && entry.extra.item.kind === "do")),
    ),
    card: active && "card" in active ? active.card : null,
    selected: reviewing ? (id ?? null) : null,
    openRequest,
    ready,
    index,
    move,
  };
}
