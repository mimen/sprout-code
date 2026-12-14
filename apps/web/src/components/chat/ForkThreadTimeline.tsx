import { ForkPriorDrafts } from "./ForkPriorDrafts";
import type { ThreadInboxExtra } from "../ForkBotQuestions";
import { useGT } from "gt-react";
import { lazy, Suspense, type ComponentProps } from "react";
import type { ScopedThreadRef, RuntimeRequestId } from "@t3tools/contracts";
import { ForkInboxNavigation } from "./forkInboxCursor";
import { ForkDecisionReading } from "./ForkDecisionPrompt";
import type { PendingUserInput } from "../../session-logic";
import { ForkCredentialCard } from "./ForkCredentialCard";
import type { SecretRequestItem } from "@t3tools/client-runtime/secret-request";
import { CommaDraftCard } from "./CommaDraftCard";
import type { ForkDraftItem } from "./forkInboxCredentials";
import { useForkBotQuestions } from "../../state/forkBots";
import ChatMarkdown from "../ChatMarkdown";
import { ThreadTimeline } from "./ThreadTimeline";

const ThreadDraft = lazy(() =>
  import("../ForkBotQuestions").then((m) => ({ default: m.ForkThreadDraft })),
);

export function ForkThreadTimeline({
  openRequest,
  reader,
  ...props
}: ComponentProps<typeof ThreadTimeline> & {
  reader: {
    request: PendingUserInput | SecretRequestItem | ForkDraftItem | ThreadInboxExtra;
    threadRef: ScopedThreadRef;
    cwd: string | undefined;
  } | null;
  openRequest: ((id: RuntimeRequestId) => boolean) | null;
}) {
  const request = reader?.request;
  const choice = request && "questions" in request ? request : null;
  const credential = request && "secretStatus" in request ? request : null;
  const draft = request && "draftStatus" in request ? request : null;
  const q = choice?.questions[0];
  const gt = useGT();
  const extra = request && "kind" in request ? request : null;
  const reading = !!extra || !!q?.forkContext || !!credential || !!draft;
  return (
    <ForkInboxNavigation value={openRequest}>
      <div className={reading ? "invisible contents" : "contents"} inert={reading}>
        <ThreadTimeline {...props} />
      </div>
      {reader && extra && (
        <div
          className="absolute inset-x-0 top-0 flex flex-col bg-background"
          style={{ bottom: props.contentInsetEndAdjustment }}
        >
          {extra.kind === "draft" ? (
            <Suspense>
              <ThreadDraft card={extra} />
            </Suspense>
          ) : (
            <ForkDecisionReading
              key={extra.kind === "item" ? extra.item.id : extra.wait.requestId}
              text={
                extra.kind === "item"
                  ? extra.item.context?.trim() || extra.item.summary
                  : (extra.wait.description ?? gt`Waiting on a background task`)
              }
              title=""
              threadRef={reader.threadRef}
              cwd={reader.cwd}
            />
          )}
        </div>
      )}
      {reader && (credential || draft) && (
        <div
          key={reader.threadRef.environmentId + ":" + (draft ?? credential)?.id}
          className="absolute inset-x-0 top-0 flex flex-col overflow-y-auto scrollbar-gutter-both bg-background"
          style={{ bottom: props.contentInsetEndAdjustment }}
        >
          <div className="mx-auto mt-auto w-full max-w-(--chat-content-max-width) p-4">
            {credential && (
              <ForkCredentialCard
                item={credential}
                environmentId={reader.threadRef.environmentId}
              />
            )}
            {draft && <DraftReader item={draft} threadRef={reader.threadRef} cwd={reader.cwd} />}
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
          >
            <ForkPriorDrafts
              inThread
              threadRef={reader.threadRef}
              requestId={choice.requestId}
              question={q}
            />
          </ForkDecisionReading>
        </div>
      )}
    </ForkInboxNavigation>
  );
}

function DraftReader({
  item,
  threadRef,
  cwd,
}: {
  item: ForkDraftItem;
  threadRef: ScopedThreadRef;
  cwd: string | undefined;
}) {
  const { drafts } = useForkBotQuestions();
  const source = drafts.find(
    (d) =>
      d.environmentId === threadRef.environmentId &&
      d.threadId === threadRef.threadId &&
      d.turnItemId === item.id &&
      d.version?.draftId === item.draftId &&
      d.version.draftUpdatedAt === item.draftUpdatedAt,
  );
  const context = item.forkContext ?? source?.context.join("\n\n");
  return (
    <div className="flex min-w-0 flex-col gap-4">
      {context && <ChatMarkdown text={context} cwd={cwd} threadRef={threadRef} />}
      <CommaDraftCard item={item} environmentId={threadRef.environmentId} />
    </div>
  );
}
