import { ArrowDownIcon, ArrowUpLeftIcon } from "lucide-react";
import { createContext, use } from "react";
import { useGT } from "gt-react";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import { TimelineRowCtx } from "./timelineRowContext";
import type { MessagesTimelineRow } from "./MessagesTimeline.logic";

type Target = { index: number; time: string };
export function forkInboxTargets(
  rows: readonly MessagesTimelineRow[],
  jump: (index: number) => void,
) {
  const targets = new Map<string, Target>();
  rows.forEach((row, index) => {
    if (row.createdAt && row.id.startsWith("item:fork:inbox:"))
      targets.set(row.id, { index, time: row.createdAt });
  });
  return { targets, jump };
}
export const ForkInboxJumps = createContext<ReturnType<typeof forkInboxTargets> | null>(null);

export function ForkInboxJump({
  id,
  topic,
  actor,
  completedAt,
}: {
  id: string;
  topic?: string;
  actor?: string | undefined;
  completedAt?: string | null;
}) {
  const navigation = use(ForkInboxJumps);
  const { timestampFormat } = use(TimelineRowCtx);
  const gt = useGT();
  const back = topic !== undefined;
  const target = navigation?.targets.get(
    back ? id.slice(0, -":delivery".length) : id + ":delivery",
  );
  if (!navigation || !target)
    return actor && completedAt ? (
      <p className="text-xs tabular-nums">
        {[gt`Answered`, actor, formatDayAwareTimestamp(completedAt, timestampFormat)].join(" · ")}
      </p>
    ) : null;
  const time = formatDayAwareTimestamp(
    back ? (navigation.targets.get(id)?.time ?? target.time) : target.time,
    timestampFormat,
  );
  const label = back
    ? gt({ context: "heading of a question the agent asks" })`Question`
    : [gt`Answered`, actor].filter(Boolean).join(" · ");
  const Icon = back ? ArrowUpLeftIcon : ArrowDownIcon;
  return (
    <button
      type="button"
      className="flex max-w-full items-center gap-1.5 rounded py-1.5 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
      aria-label={gt`Jump to message: ${{ text: [label, topic, time].filter(Boolean).join(" · ") }}`}
      onClick={() => navigation.jump(target.index)}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">{back ? topic : label}</span>
      <span className="shrink-0 tabular-nums">{time}</span>
    </button>
  );
}
