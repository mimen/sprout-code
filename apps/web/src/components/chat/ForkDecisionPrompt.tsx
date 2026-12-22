import { ForkPreparedAction } from "./ForkPreparedAction";
import { forkInboxKind } from "@t3tools/client-runtime/state/thread-requests";
import { inboxDayEnd } from "../ForkBotQuestions.logic";
import { shouldPreserveAssistantLineBreaks } from "@t3tools/shared/assistantInsights";
import { useNowMinute } from "../../hooks/useNowMinute";
import { ForkRequestIcon, ForkRequestId, type RequestKind } from "./ForkRequestIdentity";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { MenuItem } from "../ui/menu";
import { cn } from "../../lib/utils";
import { ScrollArea } from "../ui/scroll-area";
import { forkBotItemDueMs } from "@t3tools/contracts";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogTrigger,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogPanel,
} from "../ui/dialog";
import { ForkQuestionSnooze } from "./ForkInboxSnooze";
import type { PendingUserInput } from "../../session-logic";
import type { RuntimeRequestId } from "@t3tools/contracts";
import { StarIcon, BanIcon, ExpandIcon } from "lucide-react";
import { useGT } from "gt-react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import ChatMarkdown from "../ChatMarkdown";

export const inboxMarkdown =
  "md:[&_table]:text-xs! md:[&_:is(th,td)]:py-1! md:[&_h2]:text-sm! md:[&_h3]:text-sm!";

export function ForkDecisionPrompt({
  question,
  due,
  context,
  requestId,
  kind,
  threadRef,
  cwd,
}: {
  question: string;
  due?: React.ReactNode;
  requestId: string;
  kind: RequestKind;
  context?: string | undefined;
  threadRef: ScopedThreadRef;
  cwd?: string | undefined;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2 wrap-anywhere md:gap-1.5">
      <div className="flex items-start gap-2">
        <ForkRequestIcon kind={kind} />
        <div
          className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1"
          role="heading"
          aria-level={3}
        >
          <ChatMarkdown
            text={question}
            cwd={cwd}
            threadRef={threadRef}
            lineBreaks
            className="w-auto text-lg leading-snug font-semibold tracking-tight text-foreground md:text-sm md:tracking-normal"
          />
          {due}
        </div>
        <ForkRequestId id={requestId} />
      </div>
      {context && (
        <ChatMarkdown
          lineBreaks
          text={context}
          cwd={cwd}
          threadRef={threadRef}
          className={cn(
            inboxMarkdown,
            "text-sm leading-relaxed text-foreground/75 md:text-xs md:leading-5",
          )}
        />
      )}
    </div>
  );
}

export function ForkDecisionOption({
  option,
  dense = false,
}: {
  dense?: boolean;
  option: { label: string; description?: string | undefined };
}) {
  const gt = useGT();
  const label = option.label.replace(/\s*\(recommended\)$/i, "") || option.label;
  const recommended = label !== option.label || /^recommended$/i.test(option.description ?? "");
  const detail =
    option.description &&
    option.description !== option.label &&
    !/^recommended$/i.test(option.description)
      ? option.description
      : null;
  return (
    <span className={cn("flex min-w-0 flex-1 flex-col", !dense && "gap-0.5")}>
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className={cn(
            "font-medium text-foreground wrap-anywhere",
            dense ? "text-xs leading-5" : "text-sm",
          )}
        >
          {label}
        </span>
        {recommended && (
          <span className="inline-flex items-center gap-1 text-xs font-medium text-primary">
            <StarIcon aria-hidden className="size-3 fill-current" />
            {gt`Recommended`}
          </span>
        )}
      </span>
      {detail && (
        <span
          className={cn(
            "text-muted-foreground wrap-anywhere",
            dense ? "text-2xs" : "text-sm leading-5 sm:text-xs sm:leading-5",
          )}
        >
          {detail}
        </span>
      )}
    </span>
  );
}

export function ForkDueBadge({ due, short }: { due: number; short: boolean }) {
  const gt = useGT();
  const date = new Date(due).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const urgent = due <= inboxDayEnd(Date.parse(useNowMinute() + "Z"));
  const label = gt`Due ${{ date }}`;
  return (
    <Badge variant={urgent ? "error" : "warning"} size="sm">
      {urgent && <span>{gt`Urgent`}</span>}
      {short || urgent ? <span aria-label={label}>{date}</span> : label}
    </Badge>
  );
}

export function ForkRequestHeader({
  question,
  due,
  prompt,
  inline = false,
  threadRef,
  disabled,
  onDismiss,
}: {
  question: string;
  due?: React.ReactNode;
  prompt: PendingUserInput;
  inline?: boolean;
  threadRef: ScopedThreadRef;
  disabled: boolean;
  onDismiss: (id: RuntimeRequestId) => void;
}) {
  const gt = useGT();
  const phone = useMediaQuery("(max-width: 767px)");
  const loggedTask = prompt.requestId.startsWith("bot-task:");
  const reportDue = prompt.questions[0]?.forkReportDue;
  const badge =
    due ?? (reportDue ? <ForkDueBadge due={forkBotItemDueMs(reportDue)} short={phone} /> : null);
  const logged = loggedTask || prompt.requestId.startsWith("bot-item:");
  const header = (
    <div className="flex items-start gap-1 ps-3 pe-1 pt-1.5 pb-1">
      <span className="pt-1.5 pe-1">
        <ForkRequestIcon kind={forkInboxKind(prompt)} />
      </span>
      <div
        className={cn(
          "flex-1 min-w-0 pt-1 text-sm font-semibold leading-snug wrap-anywhere",
          !inline && "max-h-[18dvh] overflow-y-auto",
        )}
        dir="auto"
      >
        {question}
        {badge && <span className="ms-2 inline-block align-middle">{badge}</span>}
      </div>
      <div className="flex shrink-0 text-muted-foreground">
        {!logged && (
          <ForkQuestionSnooze
            compact
            environmentId={threadRef.environmentId}
            threadId={threadRef.threadId}
            request={prompt}
          />
        )}
        <ForkRequestId compact id={logged ? prompt.questions[0]!.id : prompt.requestId}>
          {prompt.dismissible && (
            <MenuItem disabled={disabled} onClick={() => onDismiss(prompt.requestId)}>
              <BanIcon />
              {gt`Dismiss`}
            </MenuItem>
          )}
        </ForkRequestId>
        {!phone && prompt.dismissible && (
          <Button
            size="icon-sm"
            variant="ghost"
            disabled={disabled}
            aria-label={gt`Dismiss question without answering`}
            title={gt`Dismiss question without answering`}
            onClick={() => onDismiss(prompt.requestId)}
          >
            <BanIcon />
          </Button>
        )}
      </div>
    </div>
  );
  return (
    <>
      {header}
      {prompt.questions[0]?.forkPreparedAction && (
        <ForkPreparedAction
          threadRef={threadRef}
          requestId={prompt.requestId}
          question={prompt.questions[0]}
          disabled={disabled}
        />
      )}
    </>
  );
}

export function ForkRequestContext({
  text,
  question,
  expandable,
  ...props
}: {
  text: string;
  question: string;
  expandable: boolean;
  className: string;
  threadRef: ScopedThreadRef;
  cwd: string | undefined;
}) {
  const gt = useGT();
  const long =
    expandable && (text.length > 280 || text.split("\n").length > 6 || /!\[|^```/m.test(text));
  if (!long) return <ChatMarkdown {...props} text={text} lineBreaks />;
  const intro = text.split(/\n\s*\n/)[0]?.trim();
  return (
    <>
      {intro && intro.length <= 240 && !/!\[|^```|^\|/m.test(intro) && (
        <ChatMarkdown {...props} text={intro} lineBreaks />
      )}
      <Dialog>
        <DialogTrigger render={<Button size="xs" variant="ghost" />}>
          <ExpandIcon />
          {gt`Read more`}
        </DialogTrigger>
        <DialogPopup className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>{question}</DialogTitle>
          </DialogHeader>
          <DialogPanel>
            <ChatMarkdown {...props} text={text} lineBreaks />
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </>
  );
}

export function ForkDecisionReading({
  children,
  title,
  text,
  threadRef,
  cwd,
}: {
  children?: React.ReactNode;
  title: string;
  text: string;
  threadRef: ScopedThreadRef;
  cwd?: string | undefined;
}) {
  return (
    <ScrollArea className="min-h-0 flex-1 [container-type:size]" scrollFade observeContent>
      <div className="chat-composer-lane flex min-h-[100cqh] flex-col justify-end pt-5 pb-4 sm:pt-8">
        <div className="chat-content-lane px-1 wrap-anywhere">
          {title && title !== "Question" && (
            <h2 dir="auto" className="mb-3 text-sm font-semibold leading-snug">
              {title}
            </h2>
          )}
          <ChatMarkdown
            text={text}
            cwd={cwd}
            threadRef={threadRef}
            renderInsights
            previewMarkdownFences
            lineBreaks={shouldPreserveAssistantLineBreaks(text)}
          />
          {children}
        </div>
      </div>
    </ScrollArea>
  );
}
