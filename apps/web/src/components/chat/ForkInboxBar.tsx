import {
  ChevronLeftIcon,
  ChevronRightIcon,
  InboxIcon,
  MessageCircleIcon,
  EllipsisIcon,
  ClockIcon,
} from "lucide-react";
import { ForkQuestionSnooze } from "./ForkInboxSnooze";
import { snoozedQuestionUntil } from "./ForkInboxSnooze.logic";
import { lazy, Suspense, useState } from "react";
import { forkInboxLabel } from "@t3tools/client-runtime/state/thread-requests";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import type { RuntimeRequestId, EnvironmentId, ThreadId } from "@t3tools/contracts";
import type { PendingUserInput } from "../../session-logic";

import {
  Menu,
  MenuPopup,
  MenuTrigger,
  MenuItem,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
} from "../ui/menu";
import { Button } from "../ui/button";

const BotDecisions = lazy(() =>
  import("../ForkBotQuestions").then((module) => ({ default: module.ForkThreadDecisions })),
);
export function ForkInboxBar(props: {
  environmentId: EnvironmentId;
  threadId: ThreadId;
  now: string;
  requests: readonly PendingUserInput[];
  selected: RuntimeRequestId | null;
  ready: readonly { readonly requestId: RuntimeRequestId }[];
  index: number;
  move: (index: number, review: boolean) => void;
}) {
  const gt = useGT();
  const [review, setReview] = useState(false);
  const { ready, index, move, selected } = props;
  const current = ready[index];
  const reviewing = !!selected;
  if (review && reviewing) setReview(false);
  const botOpen = review && !reviewing;
  const count = ready.length;
  const nowMs = Date.parse(props.now);
  const sleeping = props.requests.filter((r) => snoozedQuestionUntil(r.questions[0], nowMs));
  const switchTo = (i: number, answer: boolean) => {
    setReview(answer && !current);
    move(i, answer);
  };
  const showInbox = reviewing || botOpen;
  const step = (by: number) => {
    setReview(false);
    move((index + count + by) % count, true);
  };
  return (
    <>
      {botOpen && (
        <Suspense fallback={<span>{gt`Loading inbox…`}</span>}>
          <BotDecisions environmentId={props.environmentId} threadId={props.threadId} />
        </Suspense>
      )}
      <div
        data-chat-composer-resting-controls="true"
        className="@container flex w-full min-w-0 items-center gap-1 px-2 py-1.5 text-xs text-muted-foreground"
      >
        <Button
          size="xs"
          variant={!showInbox ? "secondary" : "ghost"}
          aria-pressed={!showInbox}
          onClick={() => switchTo(index, false)}
        >
          <MessageCircleIcon className="hidden @min-[25rem]:block" />
          {gt`Chat`}
        </Button>
        <Button
          size="xs"
          variant={showInbox ? "secondary" : "ghost"}
          aria-pressed={showInbox}
          onClick={() => switchTo(index, true)}
        >
          <InboxIcon className="hidden @min-[25rem]:block" />
          {gt`Inbox`}
          {!showInbox && count > 0 && (
            <span className="text-muted-foreground tabular-nums">{count}</span>
          )}
        </Button>
        <div className="min-w-0 flex-1" />
        {reviewing && count > 1 && (
          <>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Previous request`}
              onClick={() => step(-1)}
            >
              <ChevronLeftIcon />
            </Button>
            <span aria-live="polite" className="shrink-0 tabular-nums">
              {index + 1} / {count}
            </span>
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Next request`}
              onClick={() => step(1)}
            >
              <ChevronRightIcon />
            </Button>
          </>
        )}
        <Menu>
          <MenuTrigger
            render={<Button size="icon-xs" variant="ghost" aria-label={gt`More actions`} />}
          >
            <EllipsisIcon />
          </MenuTrigger>
          <MenuPopup side="top" align="end">
            <MenuItem render={<Link to="/bots/questions" />}>
              <InboxIcon />
              {gt`All inboxes`}
            </MenuItem>
            {current && (
              <MenuItem
                onClick={() => {
                  move(index, false);
                  setReview(true);
                }}
              >
                {gt`Tasks and drafts`}
              </MenuItem>
            )}
            {sleeping.length > 0 && (
              <MenuSub>
                <MenuSubTrigger>
                  <ClockIcon />
                  {gt({ context: "sidebar section" })`Snoozed`} · {sleeping.length}
                </MenuSubTrigger>
                <MenuSubPopup>
                  {sleeping.map((request) => (
                    <ForkQuestionSnooze
                      key={request.requestId}
                      environmentId={props.environmentId}
                      threadId={props.threadId}
                      request={request}
                      wake={{
                        now: props.now,
                        until: request.questions[0]!.forkSnoozedUntil!,
                        label: forkInboxLabel(request),
                      }}
                    />
                  ))}
                </MenuSubPopup>
              </MenuSub>
            )}
          </MenuPopup>
        </Menu>
      </div>
    </>
  );
}
