import { forkInboxTone } from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkBotItemDueMs, type ForkInboxFacts } from "@t3tools/contracts";
import { useGT, useLocale } from "gt-react";
import {
  CalendarDaysIcon,
  EyeIcon,
  HourglassIcon,
  SendIcon,
  SquareTerminalIcon,
  UserIcon,
  ZapIcon,
} from "lucide-react";
import type { ComponentType } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { formatShortTimestamp } from "../../timestampFormat";
import { COMMA_DRAFT_ICON } from "../chat/CommaDraftCard";
import { ForkRequestIcon, type RequestKind } from "../chat/ForkRequestIdentity";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";

type KindIcon = ComponentType<{ className?: string }>;
/** Question, credential and task look as they do in a thread. The rest follow their lead. */
const ICONS: Record<string, { readonly icon: KindIcon; readonly tone: string }> = {
  message: { icon: SendIcon, tone: "text-primary" },
  date: { icon: CalendarDaysIcon, tone: "text-sky-500" },
  code: { icon: PullRequestGlyph.pullRequest, tone: "text-success" },
  command: { icon: SquareTerminalIcon, tone: "text-muted-foreground" },
  review: { icon: EyeIcon, tone: "text-fuchsia-500" },
};
const REQUESTS: Record<string, RequestKind> = { access: "auth", task: "task" };

/** What kind of request it is. A message shows the app it goes out through. */
export function InboxKindIcon(props: {
  category: string;
  via?: string | undefined;
  className?: string;
}) {
  const className = cn("size-4 shrink-0", props.className);
  const App = props.via && (COMMA_DRAFT_ICON as Record<string, KindIcon>)[props.via];
  if (App) return <App aria-hidden className={className} />;
  const kind = ICONS[props.category];
  if (!kind)
    return <ForkRequestIcon kind={REQUESTS[props.category] ?? "question"} className={className} />;
  return <kind.icon aria-hidden className={cn(className, kind.tone)} />;
}

export function useInboxKinds() {
  const gt = useGT();
  const kinds: Record<string, { readonly one: string; readonly many: string }> = {
    decision: { one: gt`Question`, many: gt`Questions` },
    message: { one: gt`Message to send`, many: gt`Messages to send` },
    date: { one: gt`Schedule`, many: gt`Schedule` },
    code: { one: gt`PR review`, many: gt`PR reviews` },
    command: { one: gt`Command`, many: gt`Commands` },
    access: { one: gt`Credential`, many: gt`Credentials` },
    review: { one: gt`Design review`, many: gt`Design reviews` },
    task: { one: gt`Task for you`, many: gt`Tasks for you` },
  };
  // A kind this version does not know is still a question.
  return (category: string) => kinds[category] ?? kinds.decision!;
}

const hasTime = (due: string) => due.length > 10;

/** A date as the list says it: a time today, a weekday this week, a date beyond that. */
function useInboxDate() {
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
