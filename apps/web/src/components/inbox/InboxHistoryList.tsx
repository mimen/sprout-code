import { LegendList } from "@legendapp/list/react";
import {
  forkInboxBotKey,
  forkInboxEntryId,
  type ForkInboxHistoryEntry,
  matchesForkInboxSearch,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { useGT, useLocale } from "gt-react";
import { CircleCheckIcon, CircleMinusIcon, HourglassIcon, SendIcon } from "lucide-react";
import type { MouseEvent } from "react";

import type { useInboxBots } from "../../state/forkInbox";
import { InboxKindIcon } from "./InboxFacts";
import { InboxHeading, InboxLine, walkInboxLines } from "./InboxList";

function useOutcomes() {
  const gt = useGT();
  const done = "text-success-foreground";
  const quiet = "text-muted-foreground";
  const outcomes: Record<string, readonly [string, typeof SendIcon, string]> = {
    answered: [gt`Answered`, CircleCheckIcon, done],
    done: [gt({ context: "a task the user finished" })`Done`, CircleCheckIcon, done],
    handed_back: [gt`Handed back`, CircleMinusIcon, quiet],
    dismissed: [gt`Dismissed`, CircleMinusIcon, quiet],
    withdrawn: [gt`Withdrawn`, CircleMinusIcon, quiet],
    expired: [gt`Expired`, HourglassIcon, "text-destructive-foreground"],
    sending: [gt`Sending`, SendIcon, quiet],
    sent: [gt`Sent`, SendIcon, done],
    delivered: [gt`Delivered`, SendIcon, done],
    unknown: [gt`Not confirmed`, SendIcon, quiet],
    replied: [gt`You replied`, CircleCheckIcon, done],
    discarded: [gt`Discarded`, CircleMinusIcon, quiet],
  };
  return (outcome: string) => outcomes[outcome] ?? ([gt`Closed`, CircleMinusIcon, quiet] as const);
}

/** What closed lately, newest first, under the day it closed. */
export function InboxHistoryList(props: {
  rows: readonly ForkInboxHistoryEntry[];
  pending: boolean;
  bots: ReturnType<typeof useInboxBots>;
  nowMs: number;
  search: string;
  selected: string | null;
  onSelect: (entry: ForkInboxHistoryEntry) => void;
  onContextMenu?:
    | ((entry: ForkInboxHistoryEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
}) {
  const { bots, nowMs } = props;
  const gt = useGT();
  const locale = useLocale();
  const outcomeOf = useOutcomes();
  const dayOf = (iso: string) => {
    const date = new Date(iso);
    if (date.toDateString() === new Date(nowMs).toDateString()) return gt`Today`;
    const recent = nowMs - date.getTime() < 6 * 24 * 60 * 60 * 1_000;
    return date.toLocaleDateString(
      locale,
      recent ? { weekday: "long" } : { month: "long", day: "numeric" },
    );
  };
  const rows = props.rows.filter(
    (row) =>
      props.search === "" ||
      matchesForkInboxSearch(row, bots.name(forkInboxBotKey(row)), props.search),
  );
  const days = new Map<string, ForkInboxHistoryEntry[]>();
  for (const row of rows) {
    const day = dayOf(row.closedAt);
    const entries = days.get(day);
    if (entries) entries.push(row);
    else days.set(day, [row]);
  }
  const lines = [...days].flatMap(([day, entries]) => [
    { id: `day:${day}`, day, count: entries.length },
    ...entries.map((entry) => ({ id: forkInboxEntryId(entry), entry })),
  ]);
  if (lines.length === 0)
    return (
      <p role="status" className="p-5 text-sm text-muted-foreground">
        {props.pending ? gt`Loading history…` : gt`Nothing closed yet.`}
      </p>
    );
  return (
    <div className="min-h-0 flex-1 px-2 pt-2" onKeyDown={walkInboxLines}>
      <LegendList
        data={lines}
        keyExtractor={(line) => line.id}
        extraData={props.selected}
        estimatedItemSize={48}
        className="h-full"
        renderItem={({ item: line }) => {
          if (!("entry" in line)) return <InboxHeading label={line.day} count={line.count} />;
          const { entry } = line;
          const [label, Icon, tone] = outcomeOf(entry.outcome);
          return (
            <InboxLine
              icon={<InboxKindIcon category={entry.category} via={entry.via} />}
              title={entry.title}
              bot={bots.name(forkInboxBotKey(entry))}
              selected={line.id === props.selected}
              end={
                <span className={`inline-flex items-center gap-1 ${tone}`}>
                  <Icon aria-hidden className="size-3" />
                  {label}
                </span>
              }
              onClick={() => props.onSelect(entry)}
              onContextMenu={
                props.onContextMenu ? (event) => props.onContextMenu!(entry, event) : undefined
              }
            />
          );
        }}
      />
    </div>
  );
}
