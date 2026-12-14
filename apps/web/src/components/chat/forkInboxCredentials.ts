import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import {
  RuntimeRequestId,
  type OrchestrationV2TurnItem,
  type ScopedThreadRef,
  type ThreadId,
  type TurnItemId,
} from "@t3tools/contracts";

export type ForkCredentialRef = ScopedThreadRef & { readonly turnItemId?: TurnItemId };

export function forkCredentialKey(ref: ForkCredentialRef) {
  return JSON.stringify(["secret", ref.environmentId, ref.threadId, ref.turnItemId]);
}

export type ForkDraftItem = Extract<OrchestrationV2TurnItem, { type: "comma_draft" }>;

export function forkPendingCards(
  projection: ThreadStructure | null | undefined,
  threadId: ThreadId | null,
) {
  const cards: (SecretRequestItem | ForkDraftItem)[] = [];
  if (!projection || projection.thread.id !== threadId) return cards;
  for (const { item, visibility, sourceThreadId } of projection.visibleTurnItems) {
    if (
      visibility === "local" &&
      sourceThreadId === threadId &&
      item.threadId === threadId &&
      ((item.type === "secret_request" &&
        item.secretStatus === "pending" &&
        item.status === "waiting") ||
        (item.type === "comma_draft" && item.draftStatus === "open"))
    )
      cards.push(item);
  }
  return cards;
}

// This id is local to the cursor. Credentials never enter the user-input draft or response path.
export function forkCardChoice(card: SecretRequestItem | ForkDraftItem) {
  return { requestId: RuntimeRequestId.make("fork:" + card.type + ":" + card.id), card };
}

export function forkPendingCredentials(
  projection: ThreadStructure | null | undefined,
  threadId: ThreadId | null,
) {
  return forkPendingCards(projection, threadId).filter((item) => item.type === "secret_request");
}
