import {
  resolveQuestionCursor,
  type QuestionCursor,
} from "@t3tools/client-runtime/state/thread-requests";
import type { RuntimeRequestId } from "@t3tools/contracts";
import { useStableCallback } from "~/hooks/useStableCallback";
import { createContext, useState } from "react";
import { forkCredentialChoice } from "./forkInboxCredentials";
import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import type { PendingUserInput } from "../../session-logic";
import { snoozedQuestionUntil } from "./ForkInboxSnooze.logic";

export const ForkInboxNavigation = createContext<((id: RuntimeRequestId) => boolean) | null>(null);

export function useForkInboxCursor(
  scope: string,
  requests: readonly PendingUserInput[],
  now: string,
  credentials: readonly SecretRequestItem[],
) {
  const [cursor, setCursor] = useState<(QuestionCursor & { scope: string }) | null>(null);
  const time = Date.parse(now);
  const [peek, setPeek] = useState<RuntimeRequestId | null>(null);
  const ready = [
    ...requests.filter(
      (request) =>
        (request.requestId === peek &&
          cursor?.scope === scope &&
          cursor.id === peek &&
          cursor.reviewing) ||
        !snoozedQuestionUntil(request.questions[0], time),
    ),
    ...credentials.map(forkCredentialChoice),
  ];
  const openRequest = useStableCallback((target: RuntimeRequestId) => {
    const pos = requests.findIndex((r) => r.requestId === target);
    if (pos < 0) return false;
    const position = requests
      .slice(0, pos)
      .filter((r) => !snoozedQuestionUntil(r.questions[0], time)).length;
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
    credential: active && "credential" in active ? active.credential : null,
    selected: reviewing ? (id ?? null) : null,
    openRequest,
    ready,
    index,
    move,
  };
}
