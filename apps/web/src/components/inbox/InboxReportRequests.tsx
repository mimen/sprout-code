import type { ForkInboxBriefingRequest } from "@t3tools/client-runtime/state/fork-inbox-requests";
import { forkInboxClosing } from "@t3tools/client-runtime/state/fork-inbox-text";
import { snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import { useGT, useMessages } from "gt-react";
import { AlarmClockIcon, InboxIcon, Undo2Icon } from "lucide-react";
import type { ReactNode, Ref } from "react";

import { BackgroundThreadContext } from "../chat/backgroundThread";
import { ForkCardChromeContext } from "../chat/ForkDecisionPrompt";
import { ForkReplyTarget } from "../chat/ForkReplyBar";
import { QuestionBody } from "../chat/ForkQuestionCard";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Skeleton } from "../ui/skeleton";
import { ClosedCard, InboxItemFacts, ItemError, ShowInChat } from "./InboxItem";
import { InboxReply } from "./InboxReply";
import { inboxSession } from "./inboxSession";
import type { InboxActions } from "./useInboxActions";
import { useInboxQuestion } from "./useInboxQuestion";

type OpenRequest = Extract<ForkInboxBriefingRequest, { state: "open" }>;
type ClosedRequest = Extract<ForkInboxBriefingRequest, { state: "closed" }>;
const stay = () => undefined;

/** How many of a report's questions are open, on its row. */
export function InboxOpenRequests({ count }: { count: number }) {
  const gt = useGT();
  return (
    <Badge size="sm" variant="input" aria-label={gt`Open requests: ${{ count }}`}>
      <InboxIcon />
      <span className="tabular-nums">{count}</span>
    </Badge>
  );
}

/** The questions a report leads to, under its page. */
export function InboxReportRequests(props: {
  ref: Ref<HTMLElement>;
  requests: readonly ForkInboxBriefingRequest[];
  bot: string;
  nowMs: number;
  actions: InboxActions;
  /** The question the reply box is pointed at. */
  replyTo: string | null;
  onReply: (id: string) => void;
}) {
  const gt = useGT();
  const { requests } = props;
  if (requests.length === 0) return null;
  return (
    <section
      ref={props.ref}
      tabIndex={-1}
      aria-label={gt`Requests`}
      className="flex scroll-mt-5 flex-col gap-4 pt-4 outline-none"
    >
      <h3 className="text-lg/6.5 font-semibold">{gt`Requests`}</h3>
      <div className="flex flex-col gap-7">
        {requests.map((request) =>
          request.state === "open" ? (
            <OpenCard
              key={request.id}
              request={request}
              nowMs={props.nowMs}
              actions={props.actions}
              attached={request.id === props.replyTo}
              onReply={() => props.onReply(request.id)}
            />
          ) : request.state === "closed" ? (
            <ClosedRequestCard key={request.id} request={request} bot={props.bot} />
          ) : request.state === "failed" ? (
            <p key={request.id} role="status" className="text-sm text-muted-foreground">
              {gt`Could not load this request.`}
            </p>
          ) : (
            <Skeleton key={request.id} className="h-40 w-full" />
          ),
        )}
      </div>
    </section>
  );
}

function Request(props: { title: string; end?: ReactNode; children: ReactNode }) {
  return (
    <article aria-label={props.title} className="flex flex-col gap-3">
      <div className="flex min-h-6 flex-wrap items-center gap-x-5 gap-y-1">
        <h4 dir="auto" className="min-w-0 text-base/5.5 font-semibold wrap-anywhere">
          {props.title}
        </h4>
        {props.end}
      </div>
      {props.children}
    </article>
  );
}

function OpenCard(props: {
  request: OpenRequest;
  nowMs: number;
  actions: InboxActions;
  attached: boolean;
  onReply: () => void;
}) {
  const { entry, item, detail, current } = props.request;
  const gt = useGT();
  const m = useMessages();
  const question = useInboxQuestion({
    entry,
    item,
    detail,
    actions: props.actions,
    onClosed: stay,
  });
  const { single, answers } = question;
  if (!single) return null;
  const disabled = !question.answerable || !current;
  return (
    <Request
      title={entry.title}
      end={
        <>
          <InboxItemFacts due={single.forkReportDue} facts={question.facts} nowMs={props.nowMs} />
          {entry.snoozedUntil && (
            <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
              <AlarmClockIcon aria-hidden className="size-3 shrink-0" />
              {gt`Snoozed ${{
                time: snoozeWakeLabel(
                  entry.snoozedUntil,
                  { now: new Date(props.nowMs).toISOString() },
                  m,
                ),
              }}`}
            </span>
          )}
        </>
      }
    >
      <ItemError entry={entry} />
      <div className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-xs">
        {/* Several cards share the page, so the number keys belong to none of them. */}
        <BackgroundThreadContext value>
          <ForkCardChromeContext value={false}>
            <QuestionBody
              attached={props.attached}
              request={question.request}
              disabled={disabled}
              context={single.forkContext}
              footer={<ShowInChat entry={entry} itemId={item.id} />}
              questions={{
                threadRef: question.threadRef,
                cwd: question.cwd,
                supportsAttachments: question.supportsAttachments,
                sending: new Set(),
                conflict: null,
                onSelect: (_, id, value) => id === single.id && question.select(single, value),
                onDismiss: stay,
                onReply: props.onReply,
                onAnswer: (_, task) =>
                  task
                    ? question.finish(task.done)
                    : question.ready && answers && question.send(answers),
              }}
            />
          </ForkCardChromeContext>
        </BackgroundThreadContext>
      </div>
    </Request>
  );
}

function ClosedRequestCard({ request, bot }: { request: ClosedRequest; bot: string }) {
  const { entry, item, undo } = request;
  const gt = useGT();
  const m = useMessages();
  const { chosen, typed, ending } = forkInboxClosing(item, { bot, fromHistory: false, m });
  return (
    <Request
      title={entry.title}
      end={
        undo && (
          <Button
            size="xs"
            variant="outline"
            className="ms-auto"
            onClick={() => inboxSession.undoLatest()}
          >
            <Undo2Icon />
            {gt`Undo`}
          </Button>
        )
      }
    >
      <ClosedCard
        entry={entry}
        item={item}
        chosen={chosen}
        // One that ended without an answer has only its ending to tell.
        typed={item.status === "completed" ? typed : ending ? [ending.text] : []}
      />
    </Request>
  );
}

/** The report's reply box while it is pointed at one of its questions: it answers that one. */
export function InboxRequestReply(props: {
  request: OpenRequest;
  bot: string;
  actions: InboxActions;
  onShow: () => void;
  /** Points the box back at the report. */
  onClear: () => void;
}) {
  const { entry, item, detail, current } = props.request;
  const question = useInboxQuestion({
    entry,
    item,
    detail,
    actions: props.actions,
    onClosed: props.onClear,
  });
  const { single, answers, files } = question;
  if (!single) return null;
  return (
    <InboxReply
      threadRef={question.threadRef}
      draftId={files.keys[0]!}
      bot={props.bot}
      value={question.drafts[single.id]?.customAnswer ?? ""}
      onChange={(value) => question.type(single, value)}
      ready={(question.typed !== "" || question.typedFiles > 0) && !files.blocked}
      disabled={!question.answerable || !current}
      onSend={() => (single.forkTask ? question.finish(false) : answers && question.send(answers))}
      autoFocus
      about={
        <div className="pt-1.5">
          <ForkReplyTarget topic={entry.title} onShow={props.onShow} onClear={props.onClear} />
        </div>
      }
    />
  );
}
