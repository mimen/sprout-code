// fork: comma-drafts. A draft the agent placed in Comma, edited and sent from the thread.
import { useAtomValue } from "@effect/atom-react";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  AuthOrchestrationOperateScope,
  ThreadId,
  type EnvironmentId,
  type ForkCommaDraftAction,
  type ForkCommaDraftPlatform,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { T, msg, useMessages } from "gt-react";
import { ArrowUpRightIcon, MessageCircleIcon, PaperclipIcon, SendIcon } from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { GmailIcon, type Icon, IMessageIcon, SlackIcon } from "../Icons";
import { newMessageId } from "../../lib/utils";
import { useThreadShell } from "../../state/entities";
import { useEnvironmentScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatShortTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import {
  forkBotDraftChoice,
  forkBotDraftClarificationMessage,
  forkBotDraftKey,
  setForkBotDraftChoice,
  useForkBotQuestionsSession,
} from "../ForkBotQuestions.logic";
import { ForkDraftConversation, type ForkConversationDraft } from "./ForkDraftConversation";
import { WorkLogRow } from "./WorkLog";

type CommaDraftItem = Extract<OrchestrationV2TurnItem, { readonly type: "comma_draft" }>;

export const COMMA_DRAFT_ICON: Record<ForkCommaDraftPlatform, Icon> = {
  imessage: IMessageIcon,
  gmail: GmailIcon,
  slack: SlackIcon,
};

export function commaDraftFailureMessage(failure: unknown): string | null {
  return typeof failure === "object" &&
    failure !== null &&
    "_tag" in failure &&
    failure._tag === "ForkCommaDraftError" &&
    "message" in failure &&
    typeof failure.message === "string"
    ? failure.message
    : null;
}

export function CommaDraftCard(props: {
  readonly environmentId: EnvironmentId;
  readonly item: CommaDraftItem;
}) {
  const { item } = props;
  const m = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const act = useAtomCommand(serverEnvironment.actOnCommaDraft, {
    label: "act on comma draft",
    reportFailure: false,
  });
  const canAct = useAtomValue(
    serverEnvironment.actOnCommaDraft.permissionAtom(props.environmentId),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editedInComma, setEditedInComma] = useState(false);
  const [viewing, setViewing] = useState(false);
  // Two clicks can land before a render.
  const inFlight = useRef(false);
  const Icon = COMMA_DRAFT_ICON[item.platform];
  const draft = {
    environmentId: props.environmentId,
    threadId: item.threadId,
    turnItemId: item.id,
    version: { draftId: item.draftId, draftUpdatedAt: item.draftUpdatedAt },
    text: item.text,
    recipientAddress: item.recipientAddress,
    platform: item.platform,
    subject: item.subject,
  };

  const run = async (action: ForkCommaDraftAction) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const result = await act({
      environmentId: props.environmentId,
      input: {
        threadId: item.threadId,
        turnItemId: item.id,
        expected: { draftId: item.draftId, draftUpdatedAt: item.draftUpdatedAt },
        action,
      },
    }).finally(() => {
      inFlight.current = false;
      setBusy(false);
    });
    if (result._tag === "Success") {
      if (action.type === "save" && result.value.outcome === "saved" && result.value.savedVersion) {
        const edits = useForkBotQuestionsSession.getState().draftChoices;
        const previous = forkBotDraftChoice(edits, draft);
        const next = { ...draft, text: action.text, version: result.value.savedVersion };
        if (previous.subject !== undefined && !edits.has(forkBotDraftKey(next)))
          setForkBotDraftChoice(next, { subject: previous.subject });
      }
      setEditedInComma(result.value.outcome === "changed");
      return;
    }
    if (isAtomCommandInterrupted(result)) return;
    setError(
      commaDraftFailureMessage(squashAtomCommandFailure(result)) ??
        m(msg("Could not reach Comma. Try again.")),
    );
  };

  if (item.draftStatus !== "open") {
    const sent = item.draftStatus === "sent";
    const label = sent
      ? m(msg`Sent to ${{ name: item.recipientName }}`)
      : item.draftStatus === "superseded"
        ? m(msg`Replaced draft to ${{ name: item.recipientName }}`)
        : m(msg`Discarded draft to ${{ name: item.recipientName }}`);
    return (
      <div data-v2-item-type={item.type} className="flex min-w-0 flex-col">
        <WorkLogRow
          icon={<Icon className="size-3.5" />}
          label={label}
          trailing={
            <span className="flex items-center gap-2">
              {sent && item.completedAt !== null ? (
                <span className="text-xs text-muted-foreground tabular-nums">
                  {formatShortTimestamp(DateTime.formatIso(item.completedAt), timestampFormat)}
                </span>
              ) : null}
              {sent ? (
                <Button size="xs" variant="ghost-muted" onClick={() => setViewing((open) => !open)}>
                  {viewing ? <T>Hide</T> : <T>View</T>}
                </Button>
              ) : (
                <Button
                  size="xs"
                  variant="ghost-muted"
                  disabled={busy || !canAct}
                  onClick={() => void run({ type: "restore" })}
                >
                  <T>Restore</T>
                </Button>
              )}
            </span>
          }
        />
        {sent && viewing ? (
          <p className="pt-1 pb-2 pl-5 text-sm whitespace-pre-wrap wrap-anywhere text-muted-foreground">
            {item.text}
          </p>
        ) : null}
        {error !== null ? (
          <p role="alert" className="pl-5 text-xs text-destructive">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <OpenDraft
      // A new draft text from Comma or another device starts the editor over from it.
      key={`${item.draftId}:${item.draftUpdatedAt}`}
      item={item}
      draft={draft}
      Icon={Icon}
      busy={busy}
      canAct={canAct}
      error={error}
      editedInComma={editedInComma}
      onAction={run}
    />
  );
}

function OpenDraft(props: {
  readonly item: CommaDraftItem;
  readonly draft: Parameters<typeof forkBotDraftKey>[0] & ForkConversationDraft;
  readonly Icon: Icon;
  readonly busy: boolean;
  readonly canAct: boolean;
  readonly error: string | null;
  readonly editedInComma: boolean;
  readonly onAction: (action: ForkCommaDraftAction) => Promise<void>;
}) {
  const { item, Icon } = props;
  const m = useMessages();
  const draft = props.draft;
  const choice = useForkBotQuestionsSession((state) =>
    state.draftChoices.get(forkBotDraftKey(draft)),
  );
  const stored = choice?.base === draft.text ? choice : undefined;
  const text = stored?.text ?? item.text;
  const subject = stored?.subject ?? item.subject ?? "";
  const [replying, setReplying] = useState(false);
  const disabled = replying || props.busy || !props.canAct;
  const canSend = !disabled && text.trim().length > 0;

  const send = () => {
    if (!canSend) return;
    void props.onAction({
      type: "send",
      text,
      ...(item.subject !== undefined && subject !== item.subject ? { subject } : {}),
    });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      send();
    }
  };

  return (
    <section
      data-v2-item-type={item.type}
      aria-label={m(msg`Draft to ${{ name: item.recipientName }}`)}
      className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/60 bg-card p-4"
    >
      <div className="flex min-w-0 items-center gap-3">
        <Icon className="size-6 shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="wrap-anywhere text-sm font-medium text-foreground">{item.recipientName}</p>
          {item.recipientAddress !== "" && item.recipientAddress !== item.recipientName ? (
            <p className="wrap-anywhere text-xs text-muted-foreground tabular-nums">
              {item.recipientAddress}
            </p>
          ) : null}
        </div>
        <Button
          size="xs"
          variant="ghost-muted"
          render={<a href={item.url} target="_blank" rel="noopener noreferrer" />}
        >
          <span className="max-sm:sr-only">
            <T>Open in Comma</T>
          </span>
          <ArrowUpRightIcon aria-hidden />
        </Button>
      </div>
      <ForkDraftConversation draft={draft} />
      <div className="flex min-w-0 flex-col gap-2">
        {item.subject !== undefined ? (
          <Input
            aria-label={m(msg("Subject"))}
            value={subject}
            disabled={disabled}
            onChange={(event) =>
              setForkBotDraftChoice(draft, { subject: event.currentTarget.value, decision: null })
            }
          />
        ) : null}
        <Textarea
          aria-label={m(msg`Message to ${{ name: item.recipientName }}`)}
          value={text}
          disabled={disabled}
          onChange={(event) =>
            setForkBotDraftChoice(draft, { text: event.currentTarget.value, decision: null })
          }
          onBlur={(event) => {
            if (event.currentTarget.closest("section")?.contains(event.relatedTarget)) return;
            if (text !== item.text && text.trim().length > 0) {
              void props.onAction({ type: "save", text });
            }
          }}
          onKeyDown={onKeyDown}
        />
        {item.attachments.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {item.attachments.map((name) => (
              <span
                key={name}
                className="inline-flex items-center gap-1 rounded-md border border-border/60 px-2 py-0.5 text-xs text-muted-foreground"
              >
                <PaperclipIcon className="size-3" aria-hidden />
                {name}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      {props.error !== null ? (
        <p role="alert" className="text-xs text-destructive">
          {props.error}
        </p>
      ) : null}
      <ForkDraftReply
        draft={{ ...item, environmentId: draft.environmentId, subject }}
        disabled={props.busy}
        open={replying}
        onOpenChange={setReplying}
      >
        <div className="ms-auto flex flex-wrap items-center justify-end gap-2">
          {props.editedInComma ? (
            <span className="me-auto text-xs text-muted-foreground">
              <T>Edited in Comma</T>
            </span>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={disabled}
              onClick={() => void props.onAction({ type: "discard" })}
            >
              <T>Discard</T>
            </Button>
            <Button size="sm" title={m(msg("Send (⌘↵)"))} disabled={!canSend} onClick={send}>
              <T>Send</T>
              <SendIcon aria-hidden />
            </Button>
          </div>
        </div>
      </ForkDraftReply>
    </section>
  );
}

function ForkDraftReply(props: {
  readonly draft: Parameters<typeof forkBotDraftClarificationMessage>[0] & {
    readonly environmentId: EnvironmentId;
    readonly threadId: string;
  };
  readonly disabled?: boolean;
  readonly children?: ReactNode;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const { draft } = props;
  const m = useMessages();
  const thread = useThreadShell(scopeThreadRef(draft.environmentId, ThreadId.make(draft.threadId)));
  const canOperate = useEnvironmentScope(draft.environmentId, AuthOrchestrationOperateScope);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const { open, onOpenChange: setOpen } = props;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const disabled = props.disabled || busy || !canOperate || thread === null;

  const reply = async () => {
    if (disabled || thread === null || inFlight.current || !note.trim()) return;
    inFlight.current = true;
    setBusy(true);
    setError(null);
    const fallback = m(msg("Failed to send the answer."));
    try {
      const result = await startTurn({
        environmentId: draft.environmentId,
        input: {
          threadId: thread.id,
          message: {
            messageId: newMessageId(),
            role: "user",
            text: forkBotDraftClarificationMessage(draft, note),
            attachments: [],
          },
          runtimeMode: thread.runtimeMode,
          interactionMode: thread.interactionMode,
          dispatchMode: "auto",
        },
      });
      if (result._tag !== "Success") {
        setError(
          isAtomCommandInterrupted(result)
            ? fallback
            : (thrownErrorMessage(squashAtomCommandFailure(result), m) ?? fallback),
        );
      } else {
        setNote("");
        setOpen(false);
        setQueued(true);
      }
    } catch (cause) {
      setError(thrownErrorMessage(cause, m) ?? fallback);
    }
    inFlight.current = false;
    setBusy(false);
  };

  const label = m(msg("Reply to agent"));
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {open ? (
        <>
          <Textarea
            autoFocus
            rows={2}
            aria-label={m(msg`Message the agent about draft to ${{ name: draft.recipientName }}`)}
            placeholder={m(msg("Message the agent instead…"))}
            value={note}
            disabled={busy}
            onChange={(event) => setNote(event.currentTarget.value)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (
                event.key === "Enter" &&
                (event.metaKey || event.ctrlKey) &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void reply();
              }
            }}
          />
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="me-auto text-xs text-muted-foreground">{m(msg("Private"))}</span>
            <Button
              type="button"
              size="sm"
              variant="ghost-muted"
              disabled={busy}
              onClick={() => setOpen(false)}
            >
              <T>Cancel</T>
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={disabled || !note.trim()}
              onClick={() => void reply()}
            >
              <MessageCircleIcon aria-hidden />
              {label}
            </Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={disabled}
            onClick={() => {
              setOpen(true);
              setQueued(false);
            }}
          >
            <MessageCircleIcon aria-hidden />
            {label}
          </Button>
          {queued && (
            <span role="status" className="text-xs text-muted-foreground">
              {m(msg("Reply to agent queued"))}
            </span>
          )}
          {props.children}
        </div>
      )}
    </div>
  );
}
