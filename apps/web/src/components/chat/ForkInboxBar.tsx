import { Badge } from "../ui/badge";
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
import {
  ForkDraftSnooze,
  ForkQuestionSnooze,
  WakeReportItem,
  type ReportEntry,
} from "./ForkInboxSnooze";
import { snoozedQuestionUntil } from "./ForkInboxSnooze.logic";
import { lazy, Suspense } from "react";
import { forkInboxLabel } from "@t3tools/client-runtime/state/thread-requests";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import type { RuntimeRequestId, EnvironmentId, ForkBotDraft, ThreadId } from "@t3tools/contracts";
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
  extra: import("../ForkBotQuestions").ThreadInboxExtra | null;
  extraIndex: number;
  environmentId: EnvironmentId;
  threadId: ThreadId;
  now: string;
  requests: readonly PendingUserInput[];
  sleepingItems: readonly ReportEntry[];
  sleepingDrafts: readonly (ForkBotDraft & { readonly environmentId: EnvironmentId })[];
  selected: RuntimeRequestId | null;
  ready: readonly { readonly requestId: RuntimeRequestId }[];
  index: number;
  move: (index: number, review: boolean) => void;
};
export function ForkInboxBar(props: BarProps) {
  const source = useThreadShell(scopeThreadRef(props.environmentId, props.threadId));
  const controls = <InboxControls {...props} />;
  if (
    !props.extra &&
    !source?.botId &&
    !source?.botReport &&
    !(source && forkBackgroundActions(source).length)
  )
    return controls;
  return (
    <Suspense fallback={controls}>
      <BotDecisions extra={props.extra} navigation={controls} />
    </Suspense>
  );
}
function InboxControls(props: BarProps) {
  const gt = useGT();
  const { ready, index, move: switchTo, selected } = props;
  const total = ready.length;
  const nowMs = Date.parse(props.now);
  const sleeping = props.requests.filter((r) => snoozedQuestionUntil(r.questions[0], nowMs));
  const sleepingCount = sleeping.length + props.sleepingItems.length + props.sleepingDrafts.length;
  const showInbox = !!selected;
  const step = (by: number) => switchTo((index + total + by) % total, true);
  return (
    <>
      <div
        data-chat-composer-resting-controls="true"
        className="@container flex w-full min-w-0 items-center gap-1 px-2 py-1.5 text-xs text-muted-foreground"
      >
        <Button
          type="button"
          size="xs"
          variant={!showInbox ? "secondary" : "ghost"}
          aria-pressed={!showInbox}
          onClick={() => switchTo(index, false)}
        >
          <MessageCircleIcon className="hidden @min-[25rem]:block" />
          {gt`Chat`}
        </Button>
        <Button
          type="button"
          size="xs"
          variant={showInbox ? "secondary" : "ghost"}
          aria-pressed={showInbox}
          disabled={total === 0}
          onClick={() => switchTo(index, true)}
        >
          <InboxIcon className="hidden @min-[25rem]:block" />
          {gt`Inbox`}
          {!showInbox && total > 0 && (
            <Badge size="sm" variant="info">
              {total}
            </Badge>
          )}
        </Button>
        <div className="min-w-0 flex-1" />
        {showInbox && total > 1 && (
          <>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Previous request`}
              onClick={() => step(-1)}
            >
              <ChevronLeftIcon />
            </Button>
            <span aria-live="polite" className="shrink-0 tabular-nums">
              {index + 1} / {total}
            </span>
            <Button
              type="button"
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
            {props.extraIndex >= 0 && (
              <MenuItem
                onClick={() => {
                  switchTo(props.extraIndex, true);
                }}
              >
                {gt`Tasks and drafts`}
              </MenuItem>
            )}
            {sleepingCount > 0 && (
              <MenuSub>
                <MenuSubTrigger>
                  <ClockIcon />
                  {gt({ context: "sidebar section" })`Snoozed`} · {sleepingCount}
                </MenuSubTrigger>
                <MenuSubPopup>
                  {props.sleepingItems.map((entry) => (
                    <WakeReportItem key={entry.item.id} entry={entry} now={props.now} />
                  ))}
                  {props.sleepingDrafts.map((draft) => (
                    <ForkDraftSnooze
                      key={draft.turnItemId}
                      environmentId={props.environmentId}
                      draft={draft}
                      wake={{
                        now: props.now,
                        until: draft.forkSnoozedUntil!,
                        label: draft.subject
                          ? `${draft.recipientName} · ${draft.subject}`
                          : draft.recipientName,
                      }}
                    />
                  ))}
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
