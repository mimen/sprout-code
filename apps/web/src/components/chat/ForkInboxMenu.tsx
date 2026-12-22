import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { forkBackgroundActions } from "@t3tools/client-runtime/state/fork-bots";
import { forkInboxLabel } from "@t3tools/client-runtime/state/thread-requests";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ClockIcon, InboxIcon, ListTodoIcon } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { useThreadShell } from "../../state/entities";
import type { ThreadInboxExtra } from "../ForkBotQuestions";
import { orderInbox } from "../ForkBotQuestions.logic";
import { useForkInbox } from "../Sidebar.forkInbox";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Dialog, DialogHeader, DialogPanel, DialogPopup, DialogTitle } from "../ui/dialog";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "../ui/menu";
import { ForkDraftSnooze, ForkQuestionSnooze, WakeReportItem } from "./ForkInboxSnooze";
import { snoozedQuestionUntil } from "./ForkInboxSnooze.logic";
import type { useForkQuestions } from "./useForkQuestions";

const ThreadSubmissions = lazy(() =>
  import("../ForkBotQuestions").then((module) => ({ default: module.ForkThreadSubmissions })),
);
const ThreadExtras = lazy(() =>
  import("../ForkBotQuestions").then((module) => ({ default: module.ForkThreadExtras })),
);

type Questions = ReturnType<typeof useForkQuestions>;

export function ForkInboxMenu({ questions }: { questions: Questions }) {
  return questions.threadRef ? (
    <InboxMenu questions={questions} threadRef={questions.threadRef} />
  ) : null;
}

/** What waits on this thread without a place in its conversation, and what is snoozed. */
function InboxMenu({ questions, threadRef }: { questions: Questions; threadRef: ScopedThreadRef }) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const { environmentId, threadId } = threadRef;
  const { now, inline, cards } = questions;
  const source = useThreadShell(scopeThreadRef(environmentId, threadId));
  const { built, waits } = useForkInbox();
  const belongs = (entry: { environmentId: string; threadId: string }) =>
    entry.environmentId === environmentId && entry.threadId === threadId;
  const nowMs = Date.parse(now);
  const waiting: ThreadInboxExtra[] = [
    ...built.groups
      .flat()
      .filter(belongs)
      .flatMap((card) =>
        card.kind === "picker" ||
        (card.kind === "draft" && cards.some((loaded) => loaded.id === card.turnItemId))
          ? []
          : [card],
      ),
    ...waits.filter(belongs).map((wait) => ({ kind: "wait" as const, wait })),
  ];
  const extras = orderInbox(waiting, nowMs, (extra) => extra);
  const items = built.snoozed.filter(belongs);
  const drafts = built.snoozedDrafts.filter(belongs);
  const asleep = inline.filter((request) => snoozedQuestionUntil(request.questions[0], nowMs));
  const sleeping = items.length + drafts.length + asleep.length;
  const bot =
    source?.botId || source?.botReport || (source && forkBackgroundActions(source).length);
  return (
    <>
      {(extras.length > 0 || sleeping > 0) && (
        <Menu>
          <MenuTrigger
            render={
              <Button
                type="button"
                size={extras.length > 0 ? "sm" : "icon-sm"}
                variant="ghost"
                aria-label={gt`Inbox`}
                title={gt`Inbox`}
              />
            }
          >
            <InboxIcon />
            {extras.length > 0 && (
              <Badge size="sm" variant="info">
                {extras.length}
              </Badge>
            )}
          </MenuTrigger>
          <MenuPopup side="top" align="start">
            {extras.length > 0 && (
              <MenuItem onClick={() => setOpen(true)}>
                <ListTodoIcon />
                {gt`Tasks and drafts`} · {extras.length}
              </MenuItem>
            )}
            {sleeping > 0 && (
              <MenuSub>
                <MenuSubTrigger>
                  <ClockIcon />
                  {gt({ context: "sidebar section" })`Snoozed`} · {sleeping}
                </MenuSubTrigger>
                <MenuSubPopup>
                  {items.map((entry) => (
                    <WakeReportItem key={entry.item.id} entry={entry} now={now} />
                  ))}
                  {drafts.map((draft) => (
                    <ForkDraftSnooze
                      key={draft.turnItemId}
                      environmentId={environmentId}
                      draft={draft}
                      wake={{
                        now,
                        until: draft.forkSnoozedUntil!,
                        label: draft.subject
                          ? `${draft.recipientName} · ${draft.subject}`
                          : draft.recipientName,
                      }}
                    />
                  ))}
                  {asleep.map((request) => (
                    <ForkQuestionSnooze
                      key={request.requestId}
                      environmentId={environmentId}
                      threadId={threadId}
                      request={request}
                      wake={{
                        now,
                        until: request.questions[0]!.forkSnoozedUntil!,
                        label: forkInboxLabel(request),
                      }}
                    />
                  ))}
                </MenuSubPopup>
              </MenuSub>
            )}
            <MenuItem render={<Link to="/bots/questions" />}>
              <InboxIcon />
              {gt`All inboxes`}
            </MenuItem>
          </MenuPopup>
        </Menu>
      )}
      {(bot || extras.length > 0) && (
        <Suspense>
          <ThreadSubmissions />
        </Suspense>
      )}
      <Dialog open={open && extras.length > 0} onOpenChange={setOpen}>
        <DialogPopup className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{gt`Tasks and drafts`}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <Suspense>
              <ThreadExtras extras={extras} />
            </Suspense>
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}
