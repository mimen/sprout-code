import type { OrchestrationV2TurnItem } from "@t3tools/contracts";
import { FileDiffIcon, TerminalIcon, ArrowDownIcon, ArrowUpLeftIcon } from "lucide-react";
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
    if (row.kind === "work")
      for (const entry of row.groupedEntries) {
        const item = entry.projectedItem?.item;
        if (entry.forkLinkedWork && item)
          targets.set("work:" + item.id, { index, time: row.createdAt ?? "" });
      }
    if (row.createdAt && row.id.startsWith("item:fork:inbox:"))
      targets.set(row.id, { index, time: row.createdAt });
  });
  return { targets, jump };
}
export const ForkInboxJumps = createContext<ReturnType<typeof forkInboxTargets> | null>(null);

export function ForkInboxJump({
  id,
  topic,
  completedAt,
}: {
  id: string;
  topic?: string;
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
    return completedAt ? (
      <p className="text-xs tabular-nums">
        {[gt`Answered`, formatDayAwareTimestamp(completedAt, timestampFormat)]
          .filter(Boolean)
          .join(" · ")}
      </p>
    ) : null;
  const time = formatDayAwareTimestamp(
    back ? (navigation.targets.get(id)?.time ?? target.time) : target.time,
    timestampFormat,
  );
  const label = back
    ? gt({ context: "heading of a question the agent asks" })`Question`
    : gt`Answered`;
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

type Work = NonNullable<
  Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>["forkWork"]
>;
export function ForkInboxWorkLink({ work }: { work: Work }) {
  const navigation = use(ForkInboxJumps);
  const gt = useGT();
  const target = navigation?.targets.get("work:" + work.itemId);
  const Icon = work.kind === "file_change" ? FileDiffIcon : TerminalIcon;
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium">{gt`Follow-up`}</p>
      <p data-thread-find-text="true" className="wrap-anywhere text-foreground">
        {work.summary}
      </p>
      {navigation && target && (
        <button
          type="button"
          className="flex items-center gap-1.5 rounded py-1 text-xs hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          onClick={() => navigation.jump(target.index)}
        >
          <Icon aria-hidden className="size-3.5" />
          {work.kind === "file_change" ? gt`View file change` : gt`View command`}
          <ArrowDownIcon aria-hidden className="size-3" />
        </button>
      )}
    </div>
  );
}
