import type { ComponentProps } from "react";
import type { ScopedThreadRef, RuntimeRequestId } from "@t3tools/contracts";
import { ForkInboxNavigation } from "./forkInboxCursor";
import { ForkDecisionReading } from "./ForkDecisionPrompt";
import type { PendingUserInput } from "../../session-logic";
import { ThreadTimeline } from "./ThreadTimeline";

export function ForkThreadTimeline({
  openRequest,
  reader,
  ...props
}: ComponentProps<typeof ThreadTimeline> & {
  reader: { request: PendingUserInput; threadRef: ScopedThreadRef; cwd: string | undefined } | null;
  openRequest: ((id: RuntimeRequestId) => boolean) | null;
}) {
  const q = reader?.request.questions[0];
  const reading = !!q?.forkContext;
  return (
    <ForkInboxNavigation value={openRequest}>
      <div className={reading ? "invisible contents" : "contents"} inert={reading}>
        <ThreadTimeline {...props} />
      </div>
      {reader && q?.forkContext && (
        <div
          className="absolute inset-x-0 top-0 flex flex-col bg-background"
          style={{ bottom: props.contentInsetEndAdjustment }}
        >
          <ForkDecisionReading
            key={reader.request.requestId + ":" + q.id}
            text={q.forkContext}
            title={q.header}
            threadRef={reader.threadRef}
            cwd={reader.cwd}
          />
        </div>
      )}
    </ForkInboxNavigation>
  );
}
