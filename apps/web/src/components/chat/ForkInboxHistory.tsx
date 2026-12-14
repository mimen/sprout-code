import { ForkInboxJump, ForkInboxWorkLink } from "./ForkInboxJump"; // fork: inbox
import { ForkInputIcon } from "./ForkInputIcon";
import { CircleCheckIcon, CircleMinusIcon } from "lucide-react";
import { forkInboxHistory, type OrchestrationV2TurnItem } from "@t3tools/contracts";
import { ForkInboxNavigation } from "./forkInboxCursor";
import { use } from "react";
import { useGT, useMessages } from "gt-react";
import { forkInboxActor, forkInboxAuthor } from "@t3tools/client-runtime/work-log/thread-feed";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import * as DateTime from "effect/DateTime";
import ChatMarkdown from "../ChatMarkdown";
import { TimelineRowCtx } from "./timelineRowContext";
import { ThreadFindTimelineContext } from "./ThreadFindProvider";

export function ForkInboxHistory({
  item,
  children,
}: {
  item: OrchestrationV2TurnItem;
  children: React.ReactNode;
}) {
  const gt = useGT();
  const messages = useMessages();
  const { threadRef, workspaceRoot, timestampFormat, onToggleWorkEntry } = use(TimelineRowCtx);
  const find = use(ThreadFindTimelineContext);
  const openRequest = use(ForkInboxNavigation);
  const record = forkInboxHistory(item);
  if (!record) return null;
  const status =
    item.status === "waiting"
      ? gt`Open`
      : item.status === "cancelled"
        ? record.reason
          ? gt`Withdrawn`
          : gt`Dismissed`
        : gt`Answered`;
  const stamp = (version: number | undefined, author: typeof record.author) =>
    [
      version && "v" + version,
      forkInboxAuthor(author),
      author && formatDayAwareTimestamp(author.at, timestampFormat),
    ]
      .filter(Boolean)
      .join(" · ");
  const actor = forkInboxActor(record.resolvedBy, messages);
  const hasAnswer = Boolean(record.answer);
  const { topic } = record;
  return (
    <details
      key={find?.activeFindMatch?.entryId === item.id ? "match" : "normal"}
      open={find?.activeFindMatch?.entryId === item.id}
      className="group/decision my-1 text-sm"
    >
      <summary
        className="-mx-1.5 flex w-fit max-w-full cursor-pointer list-none items-center gap-2 rounded-lg px-1.5 py-1.5 text-muted-foreground hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden"
        onClick={(event) => {
          if (
            item.type === "user_input_request" &&
            item.status === "waiting" &&
            openRequest?.(item.requestId)
          )
            event.preventDefault();
          else onToggleWorkEntry(item.id);
        }}
        aria-label={[status, record.question, record.answer].filter(Boolean).join(". ")}
      >
        {hasAnswer ? (
          <CircleCheckIcon aria-hidden className="size-4 shrink-0 text-success" />
        ) : item.status === "waiting" ? (
          <ForkInputIcon className="size-4" />
        ) : (
          <CircleMinusIcon aria-hidden className="size-4 shrink-0" />
        )}
        {topic ? (
          <span
            className="max-w-[50%] truncate group-open/decision:whitespace-normal group-open/decision:wrap-anywhere"
            data-thread-find-text="true"
          >
            {topic}
          </span>
        ) : (
          <span
            className="line-clamp-2 break-words group-open/decision:line-clamp-none"
            data-thread-find-text="true"
          >
            {record.question}
          </span>
        )}
        {hasAnswer ? (
          <span
            className="line-clamp-1 min-w-0 break-words font-medium text-foreground group-open/decision:line-clamp-none group-open/decision:whitespace-pre-wrap"
            data-thread-find-text="true"
          >
            {record.answer}
          </span>
        ) : item.status === "cancelled" ? (
          <span className="shrink-0 text-xs">{status}</span>
        ) : null}
      </summary>
      <div className="ms-3 mb-3 mt-1 space-y-2 border-s-2 ps-4 text-muted-foreground">
        {record.author && (
          <p className="text-xs tabular-nums">{stamp(record.version, record.author)}</p>
        )}
        {record.detailTitle && (
          <p className="font-medium text-foreground" data-thread-find-text="true">
            {record.detailTitle}
          </p>
        )}
        <div data-thread-find-text="true">
          <ChatMarkdown
            text={record.context}
            cwd={workspaceRoot}
            threadRef={threadRef ?? undefined}
          />
        </div>
        {record.options.map((option) => (
          <p key={option} data-thread-find-text="true">
            {option}
          </p>
        ))}
        {record.reason && <p data-thread-find-text="true">{record.reason}</p>}
        {hasAnswer ? (
          <ForkInboxJump
            id={item.id}
            actor={actor}
            completedAt={item.completedAt && DateTime.formatIso(item.completedAt)}
          />
        ) : actor && item.completedAt ? (
          <p className="text-xs tabular-nums">
            {[
              status,
              actor,
              formatDayAwareTimestamp(DateTime.formatIso(item.completedAt), timestampFormat),
            ].join(" · ")}
          </p>
        ) : null}
        {record.work && <ForkInboxWorkLink work={record.work} />}
        {record.revisions.map(({ lines, id, version, author }) => (
          <section key={id} className="space-y-1 border-t pt-2">
            <span className="text-xs tabular-nums">{stamp(version, author)}</span>
            <p className="whitespace-pre-wrap wrap-anywhere" data-thread-find-text="true">
              {lines.join("\n")}
            </p>
          </section>
        ))}
        {children}
      </div>
    </details>
  );
}
