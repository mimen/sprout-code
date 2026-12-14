import { ForkRequestIcon, ForkRequestId, type RequestKind } from "./ForkRequestIdentity";
import { cn } from "../../lib/utils";
import { ScrollArea } from "../ui/scroll-area";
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

export function ForkDecisionPrompt({
  question,
  context,
  requestId,
  kind,
  threadRef,
  cwd,
}: {
  question: string;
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
        <div className="min-w-0 flex-1" role="heading" aria-level={3}>
          <ChatMarkdown
            text={question}
            cwd={cwd}
            threadRef={threadRef}
            lineBreaks
            className="text-lg leading-snug font-semibold tracking-tight text-foreground md:text-sm md:tracking-normal"
          />
        </div>
        <ForkRequestId id={requestId} />
      </div>
      {context && (
        <ChatMarkdown
          lineBreaks
          text={context}
          cwd={cwd}
          threadRef={threadRef}
          className="text-sm leading-relaxed text-foreground/75 md:text-xs md:leading-5"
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

export function ForkRequestHeader({
  question,
  prompt,
  threadRef,
  disabled,
  onDismiss,
}: {
  question: string;
  prompt: PendingUserInput;
  threadRef: ScopedThreadRef;
  disabled: boolean;
  onDismiss: (id: RuntimeRequestId) => void;
}) {
  const gt = useGT();
  const task = prompt.requestId.startsWith("bot-task:");
  const logged = task || prompt.requestId.startsWith("bot-item:");
  return (
    <div className="flex items-start gap-1 ps-4 pe-2 pt-1.5 pb-1">
      <span className="pt-1.5 pe-1">
        <ForkRequestIcon
          kind={task ? "task" : prompt.questions[0]?.forkSignInInstanceId ? "auth" : "question"}
        />
      </span>
      <div
        className="flex-1 min-w-0 max-h-[18dvh] overflow-y-auto pt-1 text-base font-semibold leading-snug wrap-anywhere"
        dir="auto"
      >
        {question}
      </div>
      <div className="flex shrink-0 text-muted-foreground">
        <ForkRequestId compact id={logged ? prompt.questions[0]!.id : prompt.requestId} />
        {!logged && (
          <ForkQuestionSnooze
            compact
            environmentId={threadRef.environmentId}
            threadId={threadRef.threadId}
            request={prompt}
          />
        )}
        {prompt.dismissible && (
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
      <div className="mx-auto w-full max-w-(--chat-content-max-width) px-4 pt-5 pb-8 wrap-anywhere max-md:flex max-md:min-h-[100cqh] max-md:flex-col max-md:justify-end max-md:pb-4 sm:pt-8">
        {title && title !== "Question" && (
          <h2 dir="auto" className="mb-3 text-lg font-semibold leading-snug tracking-tight">
            {title}
          </h2>
        )}
        <ChatMarkdown
          text={text}
          cwd={cwd}
          threadRef={threadRef}
          lineBreaks
          className="text-base leading-relaxed text-foreground/90"
        />
        {children}
      </div>
    </ScrollArea>
  );
}
