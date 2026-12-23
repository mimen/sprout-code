import type { ForkInboxBriefingRequest } from "@t3tools/client-runtime/state/fork-inbox-requests";
import { forkInboxClosing } from "@t3tools/client-runtime/state/fork-inbox-text";
import { snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import { useGT, useMessages } from "gt-react";
import { AlarmClockIcon, InboxIcon, Undo2Icon } from "lucide-react";
import { type ReactNode, type Ref, useRef } from "react";
import { flushSync } from "react-dom";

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
export function InboxReportRequests({
  ref,
  ...props
}: {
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
      ref={ref}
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
            <ClosedRequestCard
              key={request.id}
              request={request}
              bot={props.bot}
              nowMs={props.nowMs}
            />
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

function Request({
  ref,
  ...props
}: {
  ref?: Ref<HTMLElement>;
  title: string;
  end?: ReactNode;
  children: ReactNode;
}) {
  return (
    <article ref={ref} aria-label={props.title} className="flex scroll-my-5 flex-col gap-3">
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
  const card = useRef<HTMLElement>(null);
  const { single, answers } = question;
  if (!single) return null;
  const reply = () => {
    flushSync(props.onReply);
    // The box grows by the line that names the question, over the end of what was on screen.
    card.current?.scrollIntoView({ block: "nearest" });
  };
  const disabled = !question.answerable || !current;
  return (
    <Request
      ref={card}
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
                onReply: reply,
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

function ClosedRequestCard(props: { request: ClosedRequest; bot: string; nowMs: number }) {
  const { request, bot } = props;
  const { entry, item, undo } = request;
  const question = item.questions[0];
  const gt = useGT();
  const m = useMessages();
  const { chosen, typed, ending } = forkInboxClosing(item, { bot, fromHistory: false, m });
  return (
    <Request
      title={entry.title}
      end={
        <>
          {item.forkExpired ? (
            <InboxItemFacts
              due={question?.forkReportDue}
              facts={question?.forkFacts}
              nowMs={props.nowMs}
              expired
            />
          ) : (
            item.status !== "completed" &&
            ending && <span className="text-sm text-muted-foreground">{ending.text}</span>
          )}
          {undo && (
            <Button
              size="xs"
              variant="outline"
              className="ms-auto"
              onClick={() => inboxSession.undoLatest()}
            >
              <Undo2Icon />
              {gt`Undo`}
            </Button>
          )}
        </>
      }
    >
      <ClosedCard entry={entry} item={item} chosen={chosen} typed={typed} />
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
