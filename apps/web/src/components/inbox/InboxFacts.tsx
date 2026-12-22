import { forkInboxTone } from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkBotItemDueMs, type ForkInboxFacts } from "@t3tools/contracts";
import { useGT, useLocale } from "gt-react";
import {
  BanknoteIcon,
  CalendarDaysIcon,
  CircleHelpIcon,
  EyeIcon,
  HourglassIcon,
  KeyRoundIcon,
  ListTodoIcon,
  SendIcon,
  SquareTerminalIcon,
  Trash2Icon,
  UserIcon,
  ZapIcon,
} from "lucide-react";
import type { ComponentType } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatShortTimestamp } from "../../timestampFormat";
import { COMMA_DRAFT_ICON } from "../chat/CommaDraftCard";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";

const ICONS: Record<string, ComponentType<{ className?: string }>> = {
  decision: CircleHelpIcon,
  message: SendIcon,
  date: CalendarDaysIcon,
  money: BanknoteIcon,
  code: PullRequestGlyph.pullRequest,
  command: SquareTerminalIcon,
  access: KeyRoundIcon,
  review: EyeIcon,
  task: ListTodoIcon,
  cleanup: Trash2Icon,
};

/** What kind of request it is. A message shows the app it goes out through. */
export function InboxKindIcon(props: {
  category: string;
  via?: string | undefined;
  className?: string;
}) {
  const Icon =
    (props.via && (COMMA_DRAFT_ICON as Record<string, (typeof ICONS)[string]>)[props.via]) ||
    ICONS[props.category] ||
    CircleHelpIcon;
  return <Icon aria-hidden className={cn("size-4 shrink-0", props.className)} />;
}

export function useInboxKinds() {
  const gt = useGT();
  const kinds: Record<string, { readonly one: string; readonly many: string }> = {
    decision: { one: gt`Decision`, many: gt`Decisions` },
    message: { one: gt`Message to send`, many: gt`Messages to send` },
    date: { one: gt`Date`, many: gt`Dates` },
    money: { one: gt`Money`, many: gt`Money` },
    code: { one: gt`Code change`, many: gt`Code changes` },
    command: { one: gt`Command`, many: gt`Commands` },
    access: { one: gt`Access`, many: gt`Access` },
    review: { one: gt`Review`, many: gt`Reviews` },
    task: { one: gt`Task for you`, many: gt`Tasks for you` },
    cleanup: { one: gt`Cleanup`, many: gt`Cleanup` },
  };
  // A kind this version does not know reads as a decision, which is what it asks for.
  return (category: string) => kinds[category] ?? kinds.decision!;
}

const hasTime = (due: string) => due.length > 10;

/** A date as the list says it: a time today, a weekday this week, a date beyond that. */
export function useInboxDate() {
  const gt = useGT();
  const locale = useLocale();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  return (due: string, nowMs: number, options?: { readonly full?: boolean }) => {
    const at = new Date(forkBotItemDueMs(due));
    const now = new Date(nowMs);
    const time = hasTime(due)
      ? formatShortTimestamp(at.toISOString(), timestampFormat).replace(/:00(?=\s?[AP]M)/i, "")
      : "";
    if (at.toDateString() === now.toDateString())
      return time ? (options?.full ? gt`Today ${{ time }}` : time) : gt`Today`;
    const soon = at > now && forkInboxTone(due, nowMs) !== "far";
    const day = at.toLocaleDateString(
      locale,
      soon ? { weekday: "short" } : { month: "short", day: "numeric" },
    );
    return time && (soon || options?.full) ? `${day} ${time}` : day;
  };
}

const TONES = {
  late: "text-destructive-foreground",
  soon: "text-warning-foreground",
  far: "text-muted-foreground",
};

export function InboxDue(props: {
  due: string;
  nowMs: number;
  /** Beside the title, with room for the day and the time. */
  full?: boolean;
  /** Closed because the date passed. */
  expired?: boolean;
  className?: string;
}) {
  const gt = useGT();
  const date = useInboxDate()(props.due, props.nowMs, { full: props.full ?? false });
  const passed = forkBotItemDueMs(props.due) < props.nowMs;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 tabular-nums",
        TONES[forkInboxTone(props.due, props.nowMs)],
        props.className,
      )}
    >
      <HourglassIcon aria-hidden className="size-3 shrink-0" />
      {props.expired
        ? gt`Expired ${{ date }}`
        : props.full && passed
          ? gt`Was due ${{ date }}`
          : date}
    </span>
  );
}

export function InboxQuick(props: { className?: string }) {
  const gt = useGT();
  return (
    <ZapIcon
      aria-label={gt`Quick`}
      className={cn("size-3 shrink-0 fill-current text-foreground/70", props.className)}
    />
  );
}

export function InboxWaiting(props: {
  waiting: NonNullable<ForkInboxFacts["waiting"]>;
  full?: boolean;
}) {
  const { who } = props.waiting;
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1 text-muted-foreground">
      <UserIcon aria-hidden className="size-3 shrink-0" />
      <span dir="auto" className="truncate">
        {props.full ? who : who.split(" ")[0]}
      </span>
    </span>
  );
}
