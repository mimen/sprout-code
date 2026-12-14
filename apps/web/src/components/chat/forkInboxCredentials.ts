import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import type { ThreadStructure } from "@t3tools/client-runtime/state/shell";
import {
  RuntimeRequestId,
  type ScopedThreadRef,
  type ThreadId,
  type TurnItemId,
} from "@t3tools/contracts";

export type ForkCredentialRef = ScopedThreadRef & { readonly turnItemId?: TurnItemId };

export function forkCredentialKey(ref: ForkCredentialRef) {
  return JSON.stringify(["secret", ref.environmentId, ref.threadId, ref.turnItemId]);
}

export function forkPendingCredentials(
  projection: ThreadStructure | null | undefined,
  threadId: ThreadId | null,
) {
  const credentials: SecretRequestItem[] = [];
  if (!projection || projection.thread.id !== threadId) return credentials;
  for (const { item, visibility, sourceThreadId } of projection.visibleTurnItems) {
    if (
      visibility === "local" &&
      sourceThreadId === threadId &&
      item.threadId === threadId &&
      item.type === "secret_request" &&
      item.secretStatus === "pending" &&
      item.status === "waiting"
    )
      credentials.push(item);
  }
  return credentials;
}

// This id is local to the cursor. Credentials never enter the user-input draft or response path.
export function forkCredentialChoice(credential: SecretRequestItem) {
  return { requestId: RuntimeRequestId.make("fork:credential:" + credential.id), credential };
}
