import { useThreadShell } from "../../state/entities";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { forkBackgroundActions } from "@t3tools/client-runtime/state/fork-bots";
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
type BarProps = {
  environmentId: EnvironmentId;
  threadId: ThreadId;
  now: string;
  requests: readonly PendingUserInput[];
  selected: RuntimeRequestId | null;
  ready: readonly { readonly requestId: RuntimeRequestId }[];
  index: number;
  move: (index: number, review: boolean) => void;
};
export function ForkInboxBar(props: BarProps) {
  const source = useThreadShell(scopeThreadRef(props.environmentId, props.threadId));
  const controls = <InboxControls {...props} extras={[]} />;
  if (!source?.botId && !source?.botReport && !(source && forkBackgroundActions(source).length))
    return controls;
  return (
    <Suspense fallback={controls}>
      <BotDecisions
        environmentId={props.environmentId}
        threadId={props.threadId}
        ready={props.ready}
      >
        {(extras) => <InboxControls {...props} extras={extras} />}
      </BotDecisions>
    </Suspense>
  );
}
function InboxControls(props: BarProps & { extras: readonly React.ReactElement[] }) {
  const gt = useGT();
  const [extra, setExtra] = useState<{ key: React.Key | null; index: number } | null>(null);
  const { ready, index, move, selected, extras } = props;
  const current = ready[index];
  const count = ready.length;
  const total = count + extras.length;
  const found = extra ? extras.findIndex((card) => card.key === extra.key) : -1;
  const position = found >= 0 ? found : Math.min(extra?.index ?? 0, extras.length - 1);
  const card = extra && !selected ? extras[position] : undefined;
  if (extra && (!card || card.key !== extra.key))
    setExtra(card ? { key: card.key, index: position } : null);
  const activeIndex = card ? count + position : index;
  const nowMs = Date.parse(props.now);
  const sleeping = props.requests.filter((r) => snoozedQuestionUntil(r.questions[0], nowMs));
  const switchTo = (i: number, answer: boolean) => {
    const next = answer ? extras[i - count] : undefined;
    setExtra(next ? { key: next.key, index: i - count } : null);
    move(next ? index : i, answer && !next);
  };
  const showInbox = !!selected || !!card;
  const step = (by: number) => switchTo((activeIndex + total + by) % total, true);
  return (
    <>
      {card && (
        <div className="max-h-[min(46dvh,32rem)] overflow-y-auto overscroll-contain px-4 py-3">
          {card}
        </div>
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
          disabled={total === 0}
          onClick={() => switchTo(showInbox ? activeIndex : index, true)}
        >
          <InboxIcon className="hidden @min-[25rem]:block" />
          {gt`Inbox`}
          <span className="text-muted-foreground tabular-nums">{total}</span>
        </Button>
        <div className="min-w-0 flex-1" />
        {showInbox && total > 1 && (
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
              {activeIndex + 1} / {total}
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
            {current && extras.length > 0 && (
              <MenuItem
                onClick={() => {
                  switchTo(count, true);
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
