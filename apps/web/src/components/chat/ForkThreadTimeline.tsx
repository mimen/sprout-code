import type { ComponentProps } from "react";
import type { ScopedThreadRef, RuntimeRequestId } from "@t3tools/contracts";
import { ForkInboxNavigation } from "./forkInboxCursor";
import { ForkDecisionReading } from "./ForkDecisionPrompt";
import type { PendingUserInput } from "../../session-logic";
import { ForkCredentialCard } from "./ForkCredentialCard";
import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import { ThreadTimeline } from "./ThreadTimeline";

export function ForkThreadTimeline({
  openRequest,
  reader,
  ...props
}: ComponentProps<typeof ThreadTimeline> & {
  reader: {
    request: PendingUserInput | SecretRequestItem;
    threadRef: ScopedThreadRef;
    cwd: string | undefined;
  } | null;
  openRequest: ((id: RuntimeRequestId) => boolean) | null;
}) {
  const request = reader?.request;
  const choice = request && "questions" in request ? request : null;
  const credential = request && "secretStatus" in request ? request : null;
  const q = choice?.questions[0];
  const reading = !!q?.forkContext || !!credential;
  return (
    <ForkInboxNavigation value={openRequest}>
      <div className={reading ? "invisible contents" : "contents"} inert={reading}>
        <ThreadTimeline {...props} />
      </div>
      {reader && credential && (
        <div
          className="absolute inset-x-0 top-0 flex flex-col overflow-y-auto scrollbar-gutter-both bg-background"
          style={{ bottom: props.contentInsetEndAdjustment }}
        >
          <div className="mx-auto mt-auto w-full max-w-(--chat-content-max-width) p-4">
            <ForkCredentialCard item={credential} environmentId={reader.threadRef.environmentId} />
          </div>
        </div>
      )}
      {reader && choice && q?.forkContext && (
        <div
          className="absolute inset-x-0 top-0 flex flex-col bg-background"
          style={{ bottom: props.contentInsetEndAdjustment }}
        >
          <ForkDecisionReading
            key={choice.requestId + ":" + q.id}
            text={q.forkContext}
            title=""
            threadRef={reader.threadRef}
            cwd={reader.cwd}
          />
        </div>
      )}
    </ForkInboxNavigation>
  );
}
