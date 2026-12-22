import { ForkPreparedAction } from "./chat/ForkPreparedAction";
import { useInboxWorkspace } from "./ForkInboxWorkspace";
import { forkInboxFilter, forkInboxKind } from "@t3tools/client-runtime/state/thread-requests";
import { ForkRequestIcon, ForkRequestId } from "./chat/ForkRequestIdentity";
import { useLocalStorage } from "../hooks/useLocalStorage";
import * as Schema from "effect/Schema";
import type { DraftId } from "../composerDraftStore";
import { useForkAnswerFiles } from "./chat/forkAnswerFiles";
import { ForkPriorDrafts } from "./chat/ForkPriorDrafts";
import { settleSentAnswer } from "./chat/forkQuestionDrafts";
import { ComposerSurface, composerMainSurfaceClassName } from "./chat/ComposerSurface";
import { ForkInboxComposer } from "./chat/ForkInboxComposer";
import { ComposerPrimaryActions } from "./chat/ComposerPrimaryActions";
import { useMediaQuery } from "~/hooks/useMediaQuery";
import { ComposerPendingUserInputPanel } from "./chat/ComposerPendingUserInputPanel";
import { ComposerBanner } from "./chat/ComposerBanner";
import { BackgroundThreadContext } from "./chat/backgroundThread";
import { ForkInboxSignIn, ForkSignInComposer } from "./chat/ForkInboxSignIn"; // fork: inbox
import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  buildPendingUserInputAnswers,
  isPendingUserInputOptionSelected,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  seedUserInputDraftAnswers,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  AuthOrchestrationOperateScope,
  RuntimeRequestId,
  type ChatAttachment,
  type EnvironmentId,
  type ForkBotDraft,
  type ForkBotQueueEntry,
  type ForkBotResolution,
  forkBotResolution,
  type ForkBotQuestion,
  type OrchestrationV2UserInputQuestion,
  ThreadId,
} from "@t3tools/contracts";
import {
  ForkDraftSnooze,
  ForkQuestionSnooze,
  SnoozeMenu,
  useSnoozeItem,
} from "./chat/ForkInboxSnooze";
import { Link } from "@tanstack/react-router";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  MessageSquareIcon,
  AlarmClockOffIcon,
  ArrowUpRightIcon,
  ChevronRightIcon,
  ChevronLeftIcon,
  EllipsisIcon,
  ClockIcon,
  CornerDownRightIcon,
  PaperclipIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { isElectron } from "~/env";
import type { MessageResolver } from "../i18n/messages";
import { usePendingUserInputAnswers } from "../questionAttachments";
import { ForkCredentialCard } from "./chat/ForkCredentialCard";
import { type ForkBackgroundAction } from "@t3tools/client-runtime/state/fork-bots";
import { useQuietThreadProjection, useThreadShell } from "../state/entities";
import { useEnvironmentScope } from "../state/session";
import { refreshForkBotQueue, refreshForkBotQuestions, useForkBot } from "../state/forkBots";
import { serverEnvironment } from "../state/server";
import { useAtomCommand } from "../state/use-atom-command";
import { useForkInbox } from "./Sidebar.forkInbox";
import {
  forkCredentialKey,
  forkPendingCredentials,
  type ForkCredentialRef,
} from "./chat/forkInboxCredentials";
import { threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import { buildThreadRouteParams } from "../threadRoutes";
import { cn, isMacPlatform, newMessageId } from "../lib/utils";
import {
  ForkDecisionReading,
  ForkDecisionPrompt,
  ForkDueBadge,
  ForkRequestHeader,
  inboxMarkdown,
  ForkDecisionOption,
} from "./chat/ForkDecisionPrompt";
import ChatMarkdown from "./ChatMarkdown";
import { ForkDraftConversation } from "./chat/ForkDraftConversation";
import { COMMA_DRAFT_ICON, CommaDraftNotes, commaDraftFailureMessage } from "./chat/CommaDraftCard";
import { OptionRadio } from "./chat/ComposerPendingUserInputPanel";
import {
  buildForkBotDepartments,
  createForkBotSubmissionBuffer,
  filterByForkBotDepartment,
  FORK_BOT_UNDO_WINDOW_MS,
  type ForkBotCard,
  forkBotAskQuestion,
  type ForkBotDraftChoice,
  forkBotDraftChoice,
  forkBotDraftClarificationMessage,
  type ForkBotDraftDecision,
  forkBotDraftKey,
  forkBotItemAnswer,
  forkBotTaskAnswer,
  forkBotItemDismiss,
  forkBotItemKey,
  type ForkBotPendingUndoEntry,
  forkBotPickerDismissAnswers,
  forkBotRequestKey,
  type ForkBotSubmissionKind,
  hasEditableTextFocus,
  holdForkBotCardOrder,
  orderInbox,
  isForkBotDraftChoiceReady,
  isForkBotUndoShortcut,
  markForkBotDraftClarified,
  markForkBotDraftsSubmitted,
  markForkBotItemSending,
  markForkBotQuestionAnswered,
  recommendedFirst,
  resolveForkBotDepartment,
  restoreForkBotDrafts,
  restoreForkBotItem,
  restoreForkBotQuestion,
  returnForkBotDrafts,
  setForkBotDraftChoice,
  settleForkBotItem,
  settleForkBotQuestion,
  useForkBotQuestionsSession,
} from "./ForkBotQuestions.logic";
import { ForkBotQuestionsFilePane, useForkBotQuestionsPanel } from "./ForkBotQuestionsFilePane";
import { ForkBotIcon } from "./Sidebar.forkBots";
import { snoozeWakeLabel } from "./Sidebar.snooze";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { CheckboxMark } from "./ui/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "./ui/collapsible";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "./ui/menu";
import { ForkTaskActions } from "./chat/ForkTaskActions";
import { forkTaskAnswer } from "@t3tools/client-runtime/state/fork-bots";
import { ListFilterIcon, CheckIcon, MailIcon, NetworkIcon } from "lucide-react";
import { Popover, PopoverTrigger, PopoverPopup } from "./ui/popover";
import { ScrollArea } from "./ui/scroll-area";
import { SidebarInset } from "./ui/sidebar";
import { Spinner } from "./ui/spinner";
import { Input } from "./ui/input";
import { Tooltip, TooltipTrigger, TooltipPopup } from "./ui/tooltip";
import { Textarea } from "./ui/textarea";
import { toastManager } from "./ui/toast";
import { WorkspacePageContainer } from "./WorkspacePageContainer";
import { WorkspacePageHeader } from "./WorkspacePageHeader";

const typeSchema = Schema.Literals(["all", "questions", "tasks", "messages", "emails", "auth"]);
type InboxType = typeof typeSchema.Type;
function matchesType(card: Card, filter: ReturnType<typeof forkInboxFilter>) {
  return (
    card.drafts.some(filter.draft) ||
    (card.kind === "item" && filter.task(card.item)) ||
    (card.kind === "picker" && filter.question(card))
  );
}

function InboxTypeIcon({ type }: { type: InboxType }) {
  if (type === "all") return <ListFilterIcon />;
  if (type === "emails") return <MailIcon className="size-4 text-primary" />;
  if (type === "messages") return <MessageSquareIcon className="size-4 text-success" />;
  return (
    <ForkRequestIcon
      kind={type === "tasks" ? "task" : type === "questions" ? "question" : "auth"}
    />
  );
}

const departmentSchema = Schema.NullOr(Schema.String);
const clarificationRequestId = RuntimeRequestId.make("bot-draft:reply");
const NO_DRAFTS: Record<string, PendingUserInputDraftAnswer> = {};

type Draft = ForkBotDraft & { readonly environmentId: EnvironmentId };
type Card = ForkBotCard<
  ForkBotQuestion & { readonly environmentId: EnvironmentId },
  ForkBotQueueEntry & { readonly environmentId: EnvironmentId },
  Draft
>;
type ItemCard = Extract<Card, { readonly kind: "item" }>;
type PickerCard = Extract<Card, { readonly kind: "picker" }>;
type QueueEntry = ForkBotQueueEntry & { readonly environmentId: EnvironmentId };

const submissionBuffer = createForkBotSubmissionBuffer(FORK_BOT_UNDO_WINDOW_MS);

function buildUndoToastOptions(
  queued: readonly ForkBotPendingUndoEntry[],
  onClose: () => void,
  m: MessageResolver,
) {
  const latest = queued.at(-1)!;
  const title =
    latest.kind === "dismiss"
      ? latest.label
        ? m(msg`Dismissed ${{ label: latest.label }}`)
        : m(msg("Question dismissed"))
      : latest.kind === "clarify"
        ? latest.label
          ? m(msg`Clarified draft to ${{ label: latest.label }}`)
          : m(msg("Reply to agent queued"))
        : latest.label
          ? m(msg`Answered ${{ label: latest.label }}`)
          : m(msg("Answer queued"));
  const shortcut = isMacPlatform(navigator.platform) ? "⌘Z" : "Ctrl+Z";
  const description =
    queued.length === 1
      ? m(msg`${{ shortcut }} to undo`)
      : m(msg`${{ count: queued.length }} queued · ${{ shortcut }} to undo`);
  return {
    title,
    description,
    timeout: 0,
    onClose,
    data: {
      leadingIcon: <Undo2Icon aria-hidden className="size-4 text-muted-foreground" />,
      actionVariant: "outline" as const,
    },
    actionProps: {
      children: m(msg("Undo")),
      onClick: () => {
        submissionBuffer.undoLatest();
      },
    },
  };
}

const cardKey = (card: Card) =>
  card.kind === "picker"
    ? forkBotRequestKey(card)
    : card.kind === "item"
      ? forkBotItemKey(card)
      : forkBotDraftKey(card);

function InboxHeaderTitle() {
  const gt = useGT();
  const m = useMessages();
  const [queued, setQueued] = useState(submissionBuffer.getPending);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mirrors the shared undo buffer while this header is mounted
  useEffect(() => submissionBuffer.subscribe(setQueued), []);
  const confirmation = queued.length ? buildUndoToastOptions(queued, () => setQueued([]), m) : null;
  return (
    <div className="@container flex min-w-0 flex-1 items-center gap-2">
      <h1
        className={cn(
          "truncate text-sm font-medium",
          confirmation && "sr-only @min-[10rem]:not-sr-only",
        )}
      >{gt`Inbox`}</h1>
      {confirmation && (
        <div role="status" className="flex min-w-0 items-center gap-1 [-webkit-app-region:no-drag]">
          <span className="sr-only text-xs text-muted-foreground @min-[18rem]:not-sr-only @min-[18rem]:truncate">
            {confirmation.title}
          </span>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  size="xs"
                  variant="outline"
                  aria-label={confirmation.actionProps.children}
                  onClick={confirmation.actionProps.onClick}
                />
              }
            >
              <Undo2Icon />
              <span className="hidden @min-[13rem]:inline">
                {confirmation.actionProps.children}
              </span>
              {queued.length > 1 && <span className="tabular-nums">{queued.length}</span>}
            </TooltipTrigger>
            <TooltipPopup>
              {confirmation.title} · {confirmation.description}
            </TooltipPopup>
          </Tooltip>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`Close`}
            onClick={confirmation.onClose}
          >
            <XIcon />
          </Button>
        </div>
      )}
    </div>
  );
}

function useSubmissionUndo(display: "toast" | "header") {
  const m = useMessages();
  const undoToastOptions = useEffectEvent(
    (queued: readonly ForkBotPendingUndoEntry[], onClose: () => void) =>
      buildUndoToastOptions(queued, onClose, m),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- syncs imperative undo toast and window keydown/pagehide listeners with submissionBuffer while mounted
  useEffect(() => {
    let toastId: ReturnType<typeof toastManager.add> | null = null;
    const syncToast = (queued: readonly ForkBotPendingUndoEntry[]) => {
      if (queued.length === 0) {
        if (toastId !== null) {
          toastManager.close(toastId);
          toastId = null;
        }
        return;
      }
      if (toastId === null) {
        let createdId: ReturnType<typeof toastManager.add> | null = null;
        createdId = toastManager.add(
          undoToastOptions(queued, () => {
            if (toastId === createdId) toastId = null;
          }),
        );
        toastId = createdId;
      } else {
        const currentId = toastId;
        toastManager.update(
          currentId,
          undoToastOptions(queued, () => {
            if (toastId === currentId) toastId = null;
          }),
        );
      }
    };

    const unsubscribe = display === "toast" ? submissionBuffer.subscribe(syncToast) : undefined;
    if (display === "toast") syncToast(submissionBuffer.getPending());

    const onKeyDown = (event: KeyboardEvent) => {
      if (submissionBuffer.getPending().length === 0) return;
      if (!isForkBotUndoShortcut(event, isMacPlatform(navigator.platform))) return;
      const focusTarget =
        event.target === null || event.target === window || event.target === document
          ? document.activeElement
          : event.target;
      if (hasEditableTextFocus(focusTarget)) return;
      event.preventDefault();
      event.stopPropagation();
      submissionBuffer.undoLatest();
    };
    const onPageHide = () => {
      submissionBuffer.flushAll();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pagehide", onPageHide);
      unsubscribe?.();
      submissionBuffer.flushAll();
      if (toastId !== null) {
        toastManager.close(toastId);
        toastId = null;
      }
    };
  }, [display]);
}

export type ThreadInboxExtra =
  | Exclude<Card, { kind: "picker" }>
  | { kind: "wait"; wait: ForkBackgroundAction };

/** Holds the undo window for this thread's submissions, so it stays mounted while a list shows. */
export function ForkThreadSubmissions() {
  useSubmissionUndo("toast");
  return null;
}

export function ForkThreadExtras({ extras }: { extras: readonly ThreadInboxExtra[] }) {
  return (
    <div className="flex flex-col gap-3">
      {extras.map((extra) =>
        extra.kind === "wait" ? (
          <InboxWait key={extra.wait.requestId} wait={extra.wait} />
        ) : (
          <ForkBotQuestionCard key={cardKey(extra)} card={extra} />
        ),
      )}
    </div>
  );
}

/** Fork: one place to answer every thread's questions, live pickers and logged asks alike. */
export function ForkBotQuestionsPage() {
  const gt = useGT();
  const m = useMessages();
  const { pending, credentials, bots, built, nowMinute, waits, count } = useForkInbox();
  const [shown, setShown] = useState<readonly string[]>([]);
  const [selectedDepartment, setSelectedDepartment] = useLocalStorage(
    "t3code:inbox:department",
    null,
    departmentSchema,
  );
  const { order, groups: allGroups } = holdForkBotCardOrder(
    pending ? [] : shown,
    built.groups.flat(),
    cardKey,
  );
  if (!pending && (order.length !== shown.length || order.some((k, i) => k !== shown[i]))) {
    setShown(order);
  }
  const [selectedType, setSelectedType] = useLocalStorage("t3code:inbox:type", "all", typeSchema);
  const types = {
    all: gt`All types`,
    questions: gt`Questions`,
    tasks: gt`Tasks`,
    messages: gt`Messages`,
    emails: gt`Emails`,
    auth: gt`Authentication`,
  };
  const clear = () => {
    setSelectedType("all");
    setSelectedDepartment(null);
  };
  const totalCardCount = allGroups.reduce((sum, cards) => sum + cards.length, 0);
  const activeDepartment = totalCardCount > 0 ? selectedDepartment : null;
  const filter = forkInboxFilter(selectedType);
  const typedCards = allGroups.flat().filter((card) => matchesType(card, filter));
  const counts = new Map(
    buildForkBotDepartments(typedCards, bots, null, m).map((d) => [d.id, d.count]),
  );
  const departments = buildForkBotDepartments(allGroups.flat(), bots, activeDepartment, m);
  const current = departments.find((d) => d.id === activeDepartment);
  const allDepartmentsCount =
    typedCards.length + (filter.auth ? credentials.length : 0) + (filter.tasks ? waits.length : 0);
  const departmentGroups =
    activeDepartment === null
      ? allGroups
      : allGroups.filter(
          (cards) => resolveForkBotDepartment(cards[0]!, bots).id === activeDepartment,
        );
  const visibleGroups = departmentGroups
    .map((group) => group.filter((card) => matchesType(card, filter)))
    .filter((group) => group.length);
  const departmentCards = departmentGroups.flat();
  const typeCount = (type: InboxType) => {
    const candidate = forkInboxFilter(type);
    return (
      departmentCards.filter((card) => matchesType(card, candidate)).length +
      (activeDepartment === null && candidate.auth ? credentials.length : 0) +
      (activeDepartment === null && candidate.tasks ? waits.length : 0)
    );
  };
  const visibleSecrets = activeDepartment === null && filter.auth ? credentials : [];
  const visibleWaits = activeDepartment === null && filter.tasks ? waits : [];
  const grouped = inboxGroups(visibleGroups, visibleSecrets, visibleWaits, Date.parse(nowMinute));
  const olderAsks =
    selectedType === "all" || selectedType === "questions"
      ? filterByForkBotDepartment(built.olderAsks, bots, activeDepartment)
      : [];
  const snoozed = filterByForkBotDepartment<SnoozedEntry>(
    [
      ...built.snoozed.filter((e) => filter.task(e.item)),
      ...built.snoozedPickers.filter(filter.question),
      ...built.snoozedDrafts.filter(filter.draft),
    ],
    bots,
    activeDepartment,
  ).toSorted((a, b) => Date.parse(wakeTime(a)) - Date.parse(wakeTime(b)));
  const selectedDepartmentLabel =
    departments.find((department) => department.id === activeDepartment)?.label ?? "";
  const workspace = useInboxWorkspace();
  const ask = (card: Card) => {
    const subject =
      card.kind === "item"
        ? card.item.id
        : card.kind === "picker"
          ? card.questions.map((q) => q.question).join(" ")
          : card.subject || card.recipientName;
    workspace.open(
      scopeThreadRef(card.environmentId, ThreadId.make(card.threadId)),
      gt`Regarding ${{ subject }}` + "\n",
    );
  };
  const panelThread = useForkBotQuestionsPanel(
    allGroups.map((cards) =>
      scopeThreadRef(cards[0]!.environmentId, ThreadId.make(cards[0]!.threadId)),
    ),
    workspace.thread,
  );

  useSubmissionUndo("header");
  const phone = useMediaQuery("(max-width: 767px)");
  const departmentFilters =
    departments.length > 1 || activeDepartment !== null ? (
      <Menu>
        <MenuTrigger
          render={
            <Button
              size={phone ? "compact" : "xs"}
              variant={current ? "secondary" : "outline"}
              aria-label={
                gt`Filter by department` + " · " + (current?.label ?? gt`All departments`)
              }
            />
          }
        >
          {current ? (
            <ForkBotIcon
              bot={current.iconBotKey ? (bots.get(current.iconBotKey) ?? null) : null}
              className="size-4"
            />
          ) : (
            <NetworkIcon />
          )}
          <span className="sr-only max-w-20 truncate @min-[25rem]/filters:not-sr-only @min-[40rem]/filters:max-w-48">
            {current?.label ??
              (phone ? (
                <T context="department filter, all departments">All</T>
              ) : (
                gt`All departments`
              ))}
          </span>
        </MenuTrigger>
        <MenuPopup align="end" data-testid="fork-bot-department-filters">
          {[null, ...departments].map((department) => {
            const id = department?.id ?? null;
            return (
              <MenuItem
                key={id ?? "all"}
                data-testid="fork-bot-department-tab"
                data-department-id={id ?? "all"}
                onClick={() => setSelectedDepartment(id)}
              >
                {department ? (
                  <ForkBotIcon
                    bot={department.iconBotKey ? (bots.get(department.iconBotKey) ?? null) : null}
                    className="size-4"
                  />
                ) : (
                  <NetworkIcon />
                )}
                {department?.label ?? gt`All departments`}
                {activeDepartment === id && <CheckIcon />}
                <span className="ms-auto ps-4 tabular-nums text-muted-foreground">
                  {id ? (counts.get(id) ?? 0) : allDepartmentsCount}
                </span>
              </MenuItem>
            );
          })}
        </MenuPopup>
      </Menu>
    ) : null;
  const typeFilter = (
    <Menu>
      <MenuTrigger
        render={
          <Button
            size={phone ? "compact" : "xs"}
            variant={selectedType === "all" ? "outline" : "secondary"}
          />
        }
      >
        <InboxTypeIcon type={selectedType} />
        <span className="sr-only max-w-20 truncate @min-[25rem]/filters:not-sr-only @min-[40rem]/filters:max-w-48">
          {types[selectedType]}
        </span>
      </MenuTrigger>
      <MenuPopup align="end">
        {typeSchema.literals.map((type) => (
          <MenuItem key={type} onClick={() => setSelectedType(type)}>
            <InboxTypeIcon type={type} />
            {types[type]}
            {type === selectedType && <CheckIcon />}
            <span className="ms-auto ps-4 tabular-nums text-muted-foreground">
              {typeCount(type)}
            </span>
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
  if (phone)
    return (
      <PhoneInbox
        typeFilter={typeFilter}
        entries={grouped.flatMap((g) => g.entries)}
        pending={pending}
        filters={departmentFilters}
        older={olderAsks}
        snoozed={snoozed}
        now={nowMinute}
        clearFilter={activeDepartment || selectedType !== "all" ? clear : null}
        ask={ask}
        shelf={workspace.shelf}
        panel={panelThread === null ? null : <ForkBotQuestionsFilePane thread={panelThread} />}
      />
    );
  return (
    <SidebarInset className="relative h-dvh min-h-0 flex-row overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="@container/filters border-b">
          <InboxHeaderTitle />
          {departmentFilters}
          {typeFilter}
          {count > 0 ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {typeCount(selectedType)}
            </span>
          ) : null}
        </WorkspacePageHeader>
        <ScrollArea className="min-h-0 flex-1" observeContent>
          <WorkspacePageContainer className="max-w-3xl gap-4 px-4 pt-4">
            {count === 0 ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                {pending ? <Spinner size="xs" /> : null}
                {pending ? gt`Loading inbox…` : gt`No open requests.`}
              </p>
            ) : !visibleGroups.length && !visibleSecrets.length && !visibleWaits.length ? (
              <div
                data-testid="fork-bot-department-empty"
                className="flex items-center gap-3 text-sm text-muted-foreground"
              >
                <p>
                  {selectedType !== "all"
                    ? gt`No open requests.`
                    : gt`No open questions in ${{ department: selectedDepartmentLabel }}.`}
                </p>
                <Button size="xs" variant="outline" onClick={clear}>
                  <T>Show all</T>
                </Button>
              </div>
            ) : (
              grouped.map(({ key, header, entries }) => (
                <section
                  key={key}
                  data-testid="fork-bot-question-group"
                  className="flex flex-col gap-2"
                >
                  {header && <BotGroupHeader card={header} />}
                  {entries.map((entry) =>
                    entry.card ? (
                      <ForkBotQuestionCard key={entry.key} card={entry.card} ask={ask} />
                    ) : entry.wait ? (
                      <InboxWait key={entry.key} wait={entry.wait} />
                    ) : (
                      <InboxAction
                        key={entry.key}
                        thread={entry.secret}
                        label={gt`Enter credentials in thread`}
                      />
                    ),
                  )}
                </section>
              ))
            )}
            {olderAsks.length > 0 ? <OlderAsks entries={olderAsks} /> : null}
            {snoozed.length > 0 ? <SnoozedAsks entries={snoozed} now={nowMinute} /> : null}
          </WorkspacePageContainer>
        </ScrollArea>
        {workspace.shelf}
      </div>
      {panelThread === null ? null : <ForkBotQuestionsFilePane thread={panelThread} />}
    </SidebarInset>
  );
}

function inboxGroups(
  groups: Card[][],
  secrets: readonly ForkCredentialRef[],
  waits: readonly ForkBackgroundAction[],
  nowMs: number,
) {
  const byThread = new Map<
    string,
    { cards: Card[]; secrets: ForkCredentialRef[]; waits: ForkBackgroundAction[] }
  >();
  function groupFor(ref: { environmentId: string; threadId: string }) {
    const key = JSON.stringify([ref.environmentId, ref.threadId]);
    const existing = byThread.get(key);
    if (existing) return existing;
    const group = {
      cards: [] as Card[],
      secrets: [] as ForkCredentialRef[],
      waits: [] as ForkBackgroundAction[],
    };
    byThread.set(key, group);
    return group;
  }
  for (const group of groups) groupFor(group[0]!).cards.push(...group);
  for (const secret of secrets) groupFor(secret).secrets.push(secret);
  for (const wait of waits) groupFor(wait).waits.push(wait);
  return Array.from(byThread, ([key, { cards, secrets, waits }]) => {
    const entries = [
      ...cards.map((card) => ({ key: cardKey(card), card, secret: null, wait: null })),
      ...waits.map((wait) => ({ key: wait.requestId, card: null, wait, secret: null })),
      ...secrets.map((secret) => ({
        key: forkCredentialKey(secret),
        card: null,
        wait: null,
        secret,
      })),
    ];
    return {
      key,
      header: cards[0],
      entries: orderInbox(
        entries,
        nowMs,
        (e) => e.card ?? (e.secret ? { kind: "secret" } : { kind: "wait" }),
      ),
    };
  });
}

function PhoneInbox({
  entries,
  pending,
  filters,
  typeFilter,
  older,
  snoozed,
  now,
  clearFilter,
  panel,
  ask,
  shelf,
}: {
  ask: (card: Card) => void;
  shelf: React.ReactNode;
  entries: ReturnType<typeof inboxGroups>[number]["entries"];
  pending: boolean;
  filters: React.ReactNode;
  typeFilter: React.ReactNode;
  older: React.ComponentProps<typeof OlderAsks>["entries"];
  snoozed: React.ComponentProps<typeof SnoozedAsks>["entries"];
  now: string;
  clearFilter: (() => void) | null;
  panel: React.ReactNode;
}) {
  const gt = useGT();
  const [cursor, setCursor] = useState({ key: "", index: 0 });
  const found = entries.findIndex((e) => e.key === cursor.key);
  const index = found >= 0 ? found : cursor.index < entries.length ? cursor.index : 0;
  const active = entries[index];
  if (active && (cursor.key !== active.key || index !== cursor.index))
    setCursor({ key: active.key, index });
  const move = (by: number) => {
    const target = (index + entries.length + by) % entries.length;
    const entry = entries[target];
    if (entry) setCursor({ key: entry.key, index: target });
  };
  const pager = entries.length > 1 && (
    <div className="flex items-center gap-1 text-muted-foreground">
      <Button
        size="icon"
        type="button"
        variant="ghost"
        aria-label={gt`Previous request`}
        onClick={() => move(-1)}
      >
        <ChevronLeftIcon />
      </Button>
      <span aria-live="polite" className="text-xs tabular-nums">
        {index + 1} / {entries.length}
      </span>
      <Button
        size="icon"
        type="button"
        variant="ghost"
        aria-label={gt`Next request`}
        onClick={() => move(1)}
      >
        <ChevronRightIcon />
      </Button>
    </div>
  );
  const more = !!older.length || !!snoozed.length;
  return (
    <SidebarInset className="relative h-dvh min-h-0 flex-row overflow-hidden overscroll-y-none">
      <div inert={!!shelf} className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader className="@container/filters border-b">
          <InboxHeaderTitle />
          {filters}
          {typeFilter}
          {more && (
            <Popover>
              <PopoverTrigger
                render={<Button size="icon" variant="ghost" aria-label={gt`More actions`} />}
              >
                <EllipsisIcon />
              </PopoverTrigger>
              <PopoverPopup align="end" width="md" padding="compact">
                <div className="flex max-h-[60dvh] flex-col gap-4 overflow-y-auto">
                  {older.length > 0 && <OlderAsks entries={older} />}
                  {snoozed.length > 0 && <SnoozedAsks entries={snoozed} now={now} />}
                </div>
              </PopoverPopup>
            </Popover>
          )}
        </WorkspacePageHeader>
        {active?.card ? (
          <section key={active.key} className="flex min-h-0 flex-1 flex-col pb-3">
            <div className="px-4 pt-4">
              <BotGroupHeader card={active.card} ask={ask} />
            </div>
            <ForkBotQuestionCard card={active.card} reader pager={pager} />
          </section>
        ) : active?.secret || active?.wait ? (
          <>
            <div key={active.key} className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
              <div className="mt-auto shrink-0">
                {active.wait ? (
                  <InboxWait wait={active.wait} />
                ) : (
                  <InboxAction thread={active.secret} label={gt`Enter credentials in thread`} />
                )}
              </div>
            </div>
            <div className="flex justify-center pb-3">{pager}</div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 p-5 text-sm text-muted-foreground">
            {pending ? gt`Loading inbox…` : gt`No open requests.`}
            {clearFilter && (
              <Button size="xs" variant="outline" onClick={clearFilter}>
                <T>Show all</T>
              </Button>
            )}
            {snoozed.length > 0 && <SnoozedAsks entries={snoozed} now={now} />}
            {older.length > 0 && <OlderAsks entries={older} />}
          </div>
        )}
        <div className="pb-safe" />
      </div>
      {shelf}
      {panel}
    </SidebarInset>
  );
}

function InboxWait({ wait }: { wait: ForkBackgroundAction }) {
  const gt = useGT();
  return (
    <InboxAction
      thread={scopeThreadRef(wait.environmentId, wait.threadId)}
      label={wait.description ?? gt`Waiting on a background task`}
      wait={wait.taskId}
    />
  );
}

function InboxAction({
  thread,
  label,
  wait,
}: {
  wait?: string;
  thread: ForkCredentialRef;
  label: string;
}) {
  const projection = useQuietThreadProjection(wait ? null : thread)?.projection;
  const source = useThreadShell(thread);
  const live = wait
    ? undefined
    : forkPendingCredentials(projection, thread.threadId).find(
        (item) => item.id === thread.turnItemId,
      );

  if (!source) return null;
  return (
    <article
      className={
        live
          ? "md:rounded-xl md:border md:bg-card md:p-2"
          : "rounded-2xl border bg-card p-4 shadow-xs md:rounded-xl md:p-2 md:shadow-none"
      }
    >
      <div className="flex items-center gap-1 px-2">
        <ForkRequestIcon kind={wait ? "task" : "auth"} />
        <Link
          to="/$environmentId/$threadId"
          params={buildThreadRouteParams(thread)}
          className="flex items-center gap-3 rounded-lg p-2 text-sm hover:bg-muted md:gap-2 md:text-xs"
        >
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate text-xs text-muted-foreground">{source.title}</span>
            {!live && <span className="break-words">{label}</span>}
          </span>
          <ArrowUpRightIcon className="size-4 shrink-0" />
        </Link>
        {(wait || thread.turnItemId) && <ForkRequestId id={wait || thread.turnItemId!} />}
      </div>
      {live && <ForkCredentialCard item={live} environmentId={thread.environmentId} />}
    </article>
  );
}

function BotGroupHeader(props: { readonly card: Card; ask?: (card: Card) => void }) {
  const group = props.card;
  const gt = useGT();
  const bot = useForkBot(group.environmentId, group.botId);
  const thread = useThreadShell(scopeThreadRef(group.environmentId, ThreadId.make(group.threadId)));
  return (
    <header className="flex min-w-0 items-center gap-2">
      {group.botId.startsWith("thread:") ? (
        <MessageSquareIcon className="size-4 text-muted-foreground" />
      ) : (
        <ForkBotIcon bot={bot} className="size-4" />
      )}
      <h2 className="min-w-0 truncate text-sm font-medium md:text-xs">
        {bot?.lead && bot.group ? bot.group : (bot?.name ?? thread?.title ?? group.botId)}
      </h2>
      {props.ask && (
        <Button
          className="ms-auto"
          size="icon-sm"
          variant="ghost"
          aria-label={gt`Ask in thread`}
          onClick={() => props.ask?.(group)}
        >
          <MessageSquareIcon />
        </Button>
      )}
      <Link
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(
          scopeThreadRef(group.environmentId, ThreadId.make(group.threadId)),
        )}
        className={cn(
          !props.ask && "ms-auto",
          "inline-flex min-h-8 shrink-0 items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground md:min-h-6",
        )}
      >
        {gt`Open thread`}
        <ArrowUpRightIcon className="size-3.5" />
      </Link>
    </header>
  );
}

/**
 * Every card reads like the question picker: the bot's context, then each question with its
 * options and an Other box, then any Comma drafts to send or not. A live picker answers through
 * the request; a logged ask goes to the bot thread as `<id>: <answer>`.
 */
function ForkBotQuestionCard(props: {
  readonly card: Card;
  ask?: (card: Card) => void;
  reader?: boolean;
  pager?: React.ReactNode;
}) {
  const { card } = props;
  const phone = useMediaQuery("(max-width: 767px)");
  const gt = useGT();
  const m = useMessages();
  const bot = useForkBot(card.environmentId, card.botId);
  const threadRef = scopeThreadRef(card.environmentId, ThreadId.make(card.threadId));
  const thread = useThreadShell(threadRef);
  const questions: readonly OrchestrationV2UserInputQuestion[] =
    card.kind === "picker"
      ? card.questions
      : card.kind === "item"
        ? card.item.kind === "do"
          ? [
              {
                id: card.item.id,
                header: card.item.id,
                question: card.item.summary,
                forkContext: card.item.context,
                forkTask: true,
                forkManualAuth: card.item.manualAuth,
                options: [],
                allowCustomAnswer: true,
              },
            ]
          : [{ ...forkBotAskQuestion(card.item), forkContext: card.item.context }]
        : [];
  const context = card.kind === "item" ? [] : card.context;
  // Logged items are not runtime requests. Resolving a picker must not prune their drafts.
  const draftKey =
    card.kind === "picker"
      ? userInputDraftKey(card.environmentId, card.threadId, card.requestId)
      : "bot-item:" + cardKey(card);
  const stored = usePendingUserInputAnswers((state) => state[draftKey] ?? NO_DRAFTS);
  const drafts = seedUserInputDraftAnswers(questions, stored);
  const requestId = card.kind === "picker" ? card.requestId : RuntimeRequestId.make(draftKey);
  const files = useForkAnswerFiles(
    threadRef,
    requestId,
    questions.map(({ id }) => id),
  );
  const answers = buildPendingUserInputAnswers(
    questions,
    Object.fromEntries(
      questions.map(({ id }) => [id, { ...drafts[id], attachmentCount: files.counts[id] ?? 0 }]),
    ),
  );
  const itemFiles = card.kind === "item" && !!files.counts[card.item.id];
  const clarificationFiles = useForkAnswerFiles(
    threadRef,
    clarificationRequestId,
    card.drafts.map(forkBotDraftKey),
  );
  const canOperate = useEnvironmentScope(card.environmentId, AuthOrchestrationOperateScope);
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });
  const dismiss = useOrchestrationCommand(threadEnvironment.dismissUserInput, {
    reportFailure: false,
  });
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, { reportFailure: false });
  const actOnDraft = useAtomCommand(serverEnvironment.actOnCommaDraft, {
    label: "act on comma draft",
    reportFailure: false,
  });
  const canActOnDrafts = useAtomValue(
    serverEnvironment.actOnCommaDraft.permissionAtom(card.environmentId),
  );
  const error = useForkBotQuestionsSession((state) => state.errors.get(cardKey(card)) ?? null);
  const draftChoices = useForkBotQuestionsSession((state) => state.draftChoices);
  const choices = card.drafts.map((draft) => forkBotDraftChoice(draftChoices, draft));
  // A logged ask needs a pick, words or files to avoid sending a bare item ID.
  const actionsReady =
    !files.blocked &&
    !clarificationFiles.blocked &&
    choices.every(
      (choice, index) =>
        isForkBotDraftChoiceReady(choice) ||
        (choice.decision === "clarify" &&
          !!clarificationFiles.counts[forkBotDraftKey(card.drafts[index]!)]),
    );
  const ready =
    actionsReady &&
    answers !== null &&
    (card.kind !== "item" || itemFiles || (answers[card.item.id]?.length ?? 0) > 0);
  const baseAnswerable =
    (card.drafts.length === 0 ||
      (canActOnDrafts && card.drafts.every((draft) => !!draft.version))) &&
    (card.kind === "picker"
      ? canOperate && card.responseCapability !== "not_resumable"
      : card.kind === "item"
        ? canOperate && thread !== null
        : true);
  const needsClarificationSend = choices.some((choice) => choice.decision === "clarify");
  const answerable = baseAnswerable && (!needsClarificationSend || (canOperate && thread !== null));
  const showDismiss =
    card.kind === "item" ||
    card.kind === "draft" ||
    (card.kind === "picker" && card.drafts.length === 0);
  const dismissable =
    card.kind === "item"
      ? canOperate && thread !== null
      : card.kind === "draft"
        ? canActOnDrafts && card.drafts.every((draft) => !!draft.version)
        : card.kind === "picker" && card.drafts.length === 0
          ? canOperate && card.responseCapability !== "not_resumable"
          : false;

  const setDraft = (questionId: string, next: PendingUserInputDraftAnswer) =>
    usePendingUserInputAnswers.setState((state) => ({
      ...state,
      [draftKey]: { ...state[draftKey], [questionId]: next },
    }));

  const failureMessage = (result: Parameters<typeof squashAtomCommandFailure>[0]) =>
    thrownErrorMessage(squashAtomCommandFailure(result), m) ?? gt`Failed to send the answer.`;

  /**
   * Sends or discards one draft, or says why it did not go. An empty reason is a conversation that
   * moved on, which the card itself says once it is back.
   */
  const settleDraft = async (draft: Draft, choice: ForkBotDraftChoice) => {
    const isSend = choice.decision === "send";
    const result = await actOnDraft({
      environmentId: draft.environmentId,
      input: {
        threadId: draft.threadId,
        turnItemId: draft.turnItemId,
        expected: draft.version,
        action: isSend
          ? {
              type: "send",
              text: choice.text,
              seenMovedAt: draft.moved?.at ?? null,
              ...(draft.subject === undefined ? {} : { subject: choice.subject ?? draft.subject }),
            }
          : { type: "discard" },
      },
    });
    const name = draft.recipientName;
    if (result._tag !== "Success") {
      return (
        commaDraftFailureMessage(squashAtomCommandFailure(result)) ??
        gt`Could not reach Comma. Try again.`
      );
    }
    if (result.value.moved !== undefined) return "";
    if (result.value.outcome === "changed") {
      return gt`The draft to ${{ name }} was edited in Comma. Check the new text and submit again.`;
    }
    if (result.value.outcome === "gone") {
      return gt`The draft to ${{ name }} is no longer in Comma.`;
    }
    return result.value.outcome === (isSend ? "sent" : "discarded")
      ? null
      : gt`Failed to send the answer.`;
  };

  /** Hides the card, holds it for the undo window, then settles its drafts and picker. */
  const submitWithDrafts = (target: Exclude<Card, ItemCard>, taskAnswer?: string) => {
    if (!actionsReady || !answerable || (!ready && !taskAnswer)) return;
    const snappedAnswers =
      taskAnswer && target.kind === "picker" && target.questions[0]?.forkTask
        ? { [target.questions[0].id]: taskAnswer }
        : answers;
    if (target.kind === "picker" && snappedAnswers === null) return;
    const key = cardKey(target);
    const snappedChoices = [...choices];

    const targetThread = thread;
    const snappedClarifications = target.drafts.flatMap((draft, index) =>
      snappedChoices[index]!.decision === "clarify"
        ? [
            {
              draft,
              id: forkBotDraftKey(draft),
              text: forkBotDraftClarificationMessage(draft, snappedChoices[index]!.clarification),
            },
          ]
        : [],
    );
    if (snappedClarifications.length > 0 && targetThread === null) return;
    const firstClarifiedDraft = snappedClarifications[0]?.draft;
    const label =
      firstClarifiedDraft !== undefined
        ? firstClarifiedDraft.recipientName || bot?.name || target.botId
        : target.kind === "picker"
          ? target.questions[0]?.header || bot?.name || target.botId
          : target.recipientName || bot?.name || target.botId;
    const kind: ForkBotSubmissionKind = snappedClarifications.length > 0 ? "clarify" : "answer";

    if (target.kind === "picker") markForkBotQuestionAnswered(target);
    if (target.drafts.length > 0) markForkBotDraftsSubmitted(target.drafts, key);

    submissionBuffer.enqueueStandalone({
      kind,
      label,
      restore: () => {
        if (target.kind === "picker") restoreForkBotQuestion(target);
        if (target.drafts.length > 0) restoreForkBotDrafts(target.drafts, key);
      },
      dispatch: async () => {
        if (snappedClarifications.length > 0 && targetThread !== null) {
          const prepared = await clarificationFiles
            .prepare(
              draftKey,
              stored,
              Object.fromEntries(snappedClarifications.map(({ id, text }) => [id, text])),
            )
            .catch(() => ({ error: gt`Failed to send the answer.` }));
          if ("error" in prepared) {
            returnForkBotDrafts(target.drafts, key, prepared.error);
            if (target.kind === "picker") settleForkBotQuestion(target, prepared.error);
            return;
          }
          const result = await startTurn({
            environmentId: target.environmentId,
            input: {
              threadId: targetThread.id,
              message: {
                messageId: newMessageId(),
                role: "user",
                text: snappedClarifications
                  .map(({ id, text }) => {
                    const projected = prepared.answers[id];
                    return typeof projected === "string" ? projected : text;
                  })
                  .join("\n"),
                attachments: snappedClarifications.flatMap(
                  ({ id }) => prepared.attachmentsByQuestionId?.[id] ?? [],
                ),
              },
              runtimeMode: targetThread.runtimeMode,
              interactionMode: targetThread.interactionMode,
              dispatchMode: "auto",
            },
          });
          if (result._tag !== "Success") {
            const failure = isAtomCommandInterrupted(result)
              ? gt`Failed to send the answer.`
              : failureMessage(result);
            returnForkBotDrafts(target.drafts, key, failure);
            if (target.kind === "picker") settleForkBotQuestion(target, failure);
            return;
          }
        }
        for (const [index, draft] of target.drafts.entries()) {
          const failure = await settleDraft(draft, snappedChoices[index]!);
          if (failure === "") {
            restoreForkBotDrafts(target.drafts.slice(index), key);
            if (target.kind === "picker") restoreForkBotQuestion(target);
            refreshForkBotQuestions(target.environmentId);
            return;
          }
          if (failure !== null) {
            returnForkBotDrafts(target.drafts.slice(index), key, failure);
            if (target.kind === "picker") settleForkBotQuestion(target, failure);
            refreshForkBotQuestions(target.environmentId);
            return;
          }
        }
        clarificationFiles.clear();
        if (target.kind === "picker" && snappedAnswers !== null) {
          const prepared = await files
            .prepare(draftKey, stored, snappedAnswers)
            .catch(() => ({ error: gt`Failed to send the answer.` }));
          if ("error" in prepared) {
            settleForkBotQuestion(target, prepared.error);
            return;
          }
          const result = await respond({
            environmentId: target.environmentId,
            input: {
              threadId: target.threadId,
              requestId: target.requestId,
              ...prepared,
            },
          });
          if (result._tag === "Success") settleSentAnswer(threadRef, target.requestId);
          settleForkBotQuestion(
            target,
            result._tag === "Success" || isAtomCommandInterrupted(result)
              ? null
              : failureMessage(result),
          );
        }
        if (snappedClarifications.length > 0 && target.kind === "draft")
          markForkBotDraftClarified(target);
      },
    });
  };

  const dismissPicker = (picker: PickerCard) => {
    const label = picker.questions[0]?.header || bot?.name || picker.botId;
    markForkBotQuestionAnswered(picker);
    submissionBuffer.enqueueStandalone({
      kind: "dismiss",
      label,
      restore: () => restoreForkBotQuestion(picker),
      dispatch: async () => {
        const result =
          picker.responseCapability === "message"
            ? await dismiss({
                environmentId: picker.environmentId,
                input: {
                  threadId: picker.threadId,
                  requestId: picker.requestId,
                  forkRevision: picker.questions[0]?.forkRevision,
                },
              })
            : await respond({
                environmentId: picker.environmentId,
                input: {
                  threadId: picker.threadId,
                  requestId: picker.requestId,
                  answers: forkBotPickerDismissAnswers(picker.questions),
                },
              });
        settleForkBotQuestion(
          picker,
          result._tag === "Success" || isAtomCommandInterrupted(result)
            ? null
            : failureMessage(result),
          { followUp: false },
        );
      },
    });
  };

  const sendItemAnswer = (
    item: ItemCard,
    text: string,
    kind: ForkBotSubmissionKind,
    options?: { readonly followUp?: boolean },
  ) => {
    if (thread === null) return;
    const targetThread = thread;
    markForkBotItemSending(item);
    const send = async (
      batchedText: string,
      resolutions: readonly ForkBotResolution[],
      attachments: readonly ChatAttachment[] = [],
    ) => {
      const error = await startTurn({
        environmentId: item.environmentId,
        input: {
          threadId: targetThread.id,
          forkBotResolutions: resolutions,
          message: {
            messageId: newMessageId(),
            role: "user",
            text: batchedText,
            attachments,
          },
          runtimeMode: targetThread.runtimeMode,
          interactionMode: targetThread.interactionMode,
          dispatchMode: "auto",
        },
      })
        .then((result) => (result._tag === "Success" ? null : failureMessage(result)))
        .catch((cause: unknown) => thrownErrorMessage(cause, m) ?? gt`Failed to send the answer.`);
      if (error !== null)
        toastManager.add({
          type: "error",
          title: gt`Failed to send the answer.`,
          description: error,
        });
      await refreshForkBotQueue(item.environmentId);
      return error;
    };
    const settle = (error: string | null) => {
      if (error === null) {
        files.clear();
        usePendingUserInputAnswers.setState((state) => {
          if (state[draftKey] !== stored) return state;
          const next = { ...state };
          delete next[draftKey];
          return next;
        }, true);
      }
      settleForkBotItem(item, error, item.item.kind === "do" ? { followUp: false } : options);
    };
    const restore = () => restoreForkBotItem(item);
    if (kind === "clarify" || (kind === "answer" && itemFiles)) {
      submissionBuffer.enqueueStandalone({
        kind,
        label: kind === "clarify" ? "" : item.item.id,
        restore,
        dispatch: async () => {
          const prepared = await files
            .prepare(draftKey, stored, { [item.item.id]: text })
            .catch(() => ({ error: gt`Failed to send the answer.` }));
          if ("error" in prepared) return settle(prepared.error);
          const projected = prepared.answers[item.item.id];
          settle(
            await send(
              typeof projected === "string" ? projected : text,
              [forkBotResolution(item.item)],
              prepared.attachmentsByQuestionId?.[item.item.id],
            ),
          );
        },
      });
      return;
    }
    submissionBuffer.enqueueBatched({
      kind,
      label: item.item.id,
      threadKey: `${item.environmentId}\n${item.threadId}`,
      text,
      resolution: forkBotResolution(item.item),
      send,
      settle,
      restore,
    });
  };

  const single = questions.length === 1 ? questions[0] : undefined;
  const task = (card.kind === "item" && card.item.kind === "do") || !!single?.forkTask;
  const reply = task && single ? (drafts[single.id]?.customAnswer?.trim() ?? "") : "";
  const hasReply = !!reply || !!(single && files.counts[single.id]);
  const submitTask = (done: boolean) => {
    if (!task || !answerable || !actionsReady || (!done && !hasReply)) return;
    if (card.kind === "picker") submitWithDrafts(card, forkTaskAnswer(reply, done));
    else if (card.kind === "item")
      sendItemAnswer(
        card,
        forkBotTaskAnswer(card.item.id, reply, done),
        done ? "answer" : "clarify",
      );
  };
  const submitItem = (item: ItemCard) => {
    if (task) return submitTask(false);
    const answer = answers?.[item.item.id];
    if (!ready || !answerable || answer === undefined) return;
    sendItemAnswer(item, forkBotItemAnswer(item.item.id, answer), "answer");
  };

  const dismissDraft = (target: Extract<Card, { readonly kind: "draft" }>) => {
    const key = cardKey(target);
    const label = target.recipientName || bot?.name || target.botId;
    const snappedChoices = [...choices];
    markForkBotDraftsSubmitted(target.drafts, key);
    submissionBuffer.enqueueStandalone({
      kind: "dismiss",
      label,
      restore: () => restoreForkBotDrafts(target.drafts, key),
      dispatch: async () => {
        for (const [index, draft] of target.drafts.entries()) {
          const failure = await settleDraft(draft, {
            ...snappedChoices[index]!,
            decision: "discard",
          });
          if (failure !== null) {
            returnForkBotDrafts(target.drafts.slice(index), key, failure);
            refreshForkBotQuestions(target.environmentId);
            return;
          }
        }
        refreshForkBotQuestions(target.environmentId);
      },
    });
  };

  const dismissItem = (item: ItemCard) => {
    sendItemAnswer(item, forkBotItemDismiss(item.item.id), "dismiss", { followUp: false });
  };

  const mobileQuestion =
    phone &&
    single &&
    !card.drafts.length &&
    (props.reader || !context.length) &&
    (card.kind === "item" || (card.kind === "picker" && card.responseCapability === "message"))
      ? single
      : null;
  const actionSize = phone ? "sm-touch" : "xs";
  const taskActions = task ? (
    <ForkTaskActions
      reply={hasReply}
      disabled={!answerable || !actionsReady}
      size={actionSize}
      onSubmit={submitTask}
    />
  ) : null;
  const snoozeControl =
    card.kind === "item" ? (
      <ItemSnoozeMenu
        entry={card}
        disabled={!canOperate}
        size={mobileQuestion ? (task ? "sm-touch" : "sm") : actionSize}
      />
    ) : card.kind === "picker" && card.questions[0]?.forkRevision ? (
      <ForkQuestionSnooze
        size={actionSize}
        environmentId={card.environmentId}
        threadId={card.threadId}
        request={card}
      />
    ) : card.kind === "draft" && card.version ? (
      <ForkDraftSnooze size={actionSize} environmentId={card.environmentId} draft={card} />
    ) : null;
  const dueBadge = card.due === null ? null : <ForkDueBadge due={card.due} short={phone && task} />;
  const dismissQuestion = () => {
    if (card.kind === "item") dismissItem(card);
    else if (card.kind === "picker") dismissPicker(card);
    else dismissDraft(card);
  };
  const submit = () => {
    if (card.kind === "item") submitItem(card);
    else submitWithDrafts(card);
  };
  return (
    <article
      data-testid="fork-bot-question-card"
      className={
        props.reader
          ? mobileQuestion
            ? "flex min-h-0 flex-1 flex-col [&>[data-slot=composer-shell]]:w-[calc(100%-1.5rem)]"
            : "flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4"
          : mobileQuestion
            ? "flex min-w-0 flex-col gap-1"
            : "flex min-w-0 flex-col gap-4 rounded-2xl border border-foreground/10 bg-card p-4 shadow-xs md:gap-3 md:rounded-xl md:py-3 md:shadow-none"
      }
    >
      {(!dueBadge ||
        task ||
        (mobileQuestion && card.kind === "picker" && mobileQuestion.forkReportDue)) &&
      card.followUpTo === null ? null : (
        <div
          className={cn(
            "flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground",
            props.reader && mobileQuestion && "px-4 pt-1",
          )}
        >
          {!task && dueBadge}
          {card.followUpTo === null ? null : (
            <span
              data-testid="fork-bot-question-follow-up"
              className="flex min-w-0 items-center gap-1.5"
            >
              <CornerDownRightIcon className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate">
                {card.followUpTo
                  ? gt`Follow-up to “${{ header: card.followUpTo }}”`
                  : gt`Follow-up to your answer`}
              </span>
            </span>
          )}
        </div>
      )}
      {props.reader && mobileQuestion ? (
        <ForkDecisionReading
          key={mobileQuestion.id}
          title={
            mobileQuestion.header === mobileQuestion.question || card.kind === "item"
              ? ""
              : mobileQuestion.header
          }
          text={
            [...context, mobileQuestion.forkContext].filter(Boolean).join("\n\n") ||
            mobileQuestion.question
          }
          threadRef={threadRef}
        >
          {card.kind === "picker" && (
            <ForkPriorDrafts
              threadRef={threadRef}
              requestId={card.requestId}
              question={mobileQuestion}
            />
          )}
        </ForkDecisionReading>
      ) : context.length > 0 ? (
        <Collapsible defaultOpen>
          <CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
            <ChevronRightIcon className="size-3.5 transition-transform group-data-panel-open:rotate-90" />
            {gt`Context`}
          </CollapsibleTrigger>
          <CollapsiblePanel>
            <div className="mt-2 flex flex-col divide-y rounded-lg bg-muted/40">
              {context.map((text) => (
                <ChatMarkdown
                  key={text}
                  text={text}
                  cwd={undefined}
                  threadRef={threadRef}
                  className={cn(
                    inboxMarkdown,
                    "p-3 text-sm wrap-anywhere md:p-2 md:text-xs md:leading-5",
                  )}
                />
              ))}
            </div>
          </CollapsiblePanel>
        </Collapsible>
      ) : null}
      {mobileQuestion?.forkSignInInstanceId && card.kind === "picker" ? (
        <ComposerSurface.Shell>
          <ComposerSurface.Host>
            <ForkSignInComposer
              prompt={{
                requestId: card.requestId,
                createdAt: card.createdAt,
                questions: [{ ...mobileQuestion, multiSelect: false }],
                responseMode: "message",
                responseCapability: card.responseCapability,
                dismissible: dismissable,
              }}
              threadRef={threadRef}
              disabled={!answerable}
              onDismiss={dismissQuestion}
              reading={props.reader}
              navigation={<div className="flex justify-center py-1">{props.pager}</div>}
            />
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      ) : mobileQuestion ? (
        <ComposerSurface.Shell>
          <ComposerBanner.Attachment>
            <ComposerBanner.Root variant="info">
              <BackgroundThreadContext value={true}>
                {task ? (
                  <ForkRequestHeader
                    question={mobileQuestion.question}
                    due={dueBadge}
                    prompt={{
                      requestId:
                        card.kind === "picker"
                          ? card.requestId
                          : RuntimeRequestId.make("bot-task:" + mobileQuestion.id),
                      createdAt: card.kind === "picker" ? card.createdAt : "",
                      questions: [{ ...mobileQuestion, multiSelect: false }],
                      responseMode: "message",
                      responseCapability: "message",
                      dismissible: dismissable,
                    }}
                    threadRef={threadRef}
                    disabled={!answerable}
                    onDismiss={dismissQuestion}
                  />
                ) : (
                  <ComposerPendingUserInputPanel
                    forkReadingContext={!!props.reader}
                    pendingUserInputs={[
                      {
                        requestId:
                          card.kind === "picker" ? card.requestId : RuntimeRequestId.make(draftKey),
                        createdAt: card.kind === "picker" ? card.createdAt : "",
                        questions: [
                          { ...mobileQuestion, multiSelect: mobileQuestion.multiSelect ?? false },
                        ],
                        responseMode: "message",
                        responseCapability: "message",
                        dismissible: dismissable,
                      },
                    ]}
                    threadRef={threadRef}
                    cwd={undefined}
                    disabled={!answerable}
                    respondingRequestIds={[]}
                    answers={drafts}
                    questionIndex={0}
                    onToggleOption={(id, value) => {
                      setDraft(
                        id,
                        togglePendingUserInputOptionSelection(mobileQuestion, drafts[id], value),
                      );
                      return true;
                    }}
                    onAdvance={() => {}}
                    onDismiss={dismissQuestion}
                  />
                )}
              </BackgroundThreadContext>
            </ComposerBanner.Root>
          </ComposerBanner.Attachment>
          <ComposerSurface.Host>
            <form
              className={composerMainSurfaceClassName()}
              onSubmit={(event) => {
                event.preventDefault();
                if (ready && answerable) submit();
              }}
            >
              {mobileQuestion.allowCustomAnswer !== false && (
                <ForkInboxComposer
                  key={draftKey}
                  environmentId={threadRef.environmentId}
                  threadId={threadRef.threadId}
                  draftId={files.keys[0]!}
                  compact={false}
                  ariaLabel={gt`Other answer for ${{ header: mobileQuestion.header }}`}
                  placeholder={task ? gt`Reply to agent` : gt`Write your own answer`}
                  disabled={!answerable}
                  value={drafts[mobileQuestion.id]?.customAnswer ?? ""}
                  onChange={(value) =>
                    setDraft(
                      mobileQuestion.id,
                      setPendingUserInputCustomAnswer(
                        mobileQuestion,
                        drafts[mobileQuestion.id],
                        value,
                      ),
                    )
                  }
                />
              )}
              <div className="flex flex-wrap items-center justify-end gap-2 px-2.5 pb-2">
                {props.pager && <div className="me-auto">{props.pager}</div>}
                {error && (
                  <p role="alert" className="me-auto text-xs text-destructive-foreground">
                    {error}
                  </p>
                )}
                <ComposerPrimaryActions
                  compact
                  canOperateThread={answerable}
                  pendingAction={{
                    forkTask: task
                      ? { reply: hasReply, blocked: !actionsReady, onSubmit: submitTask }
                      : null,
                    questionIndex: 0,
                    isLastQuestion: true,
                    canAdvance: ready,
                    isResponding: false,
                    isComplete: ready,
                  }}
                  isRunning={false}
                  canInterrupt={false}
                  isSendBusy={false}
                  sendDisabledReason={null}
                  isEnvironmentUnavailable={false}
                  isPreparingWorktree={false}
                  hasSendableContent={ready}
                  onPreviousPendingQuestion={() => {}}
                  onInterrupt={() => {}}
                >
                  {!mobileQuestion.forkRevision && snoozeControl}
                </ComposerPrimaryActions>
              </div>
            </form>
          </ComposerSurface.Host>
        </ComposerSurface.Shell>
      ) : (
        questions.map((question, index) => (
          <QuestionBlock
            key={question.id}
            task={task}
            due={task && dueBadge}
            question={question}
            phone={phone}
            requestId={card.kind === "picker" ? card.requestId : undefined}
            draftId={files.keys[index]!}
            draftIds={files.keys}
            draft={drafts[question.id]}
            disabled={!baseAnswerable}
            threadRef={threadRef}
            onChange={(next) => setDraft(question.id, next)}
          />
        ))
      )}
      {card.drafts.map((draft, index) => (
        <DraftBlock
          key={forkBotDraftKey(draft)}
          draft={draft}
          draftId={clarificationFiles.keys[index]!}
          draftIds={clarificationFiles.keys}
          choice={choices[index]!}
          disabled={!baseAnswerable}
        />
      ))}
      {!mobileQuestion && props.pager && (
        <div className="sticky bottom-0 z-10 order-last mt-auto flex justify-center bg-background py-1">
          {props.pager}
        </div>
      )}
      {!mobileQuestion && (
        <footer className="flex flex-wrap items-center justify-end gap-2 md:gap-1.5">
          {error === null ? null : (
            <p className="me-auto text-xs text-destructive-foreground">{error}</p>
          )}
          {card.kind === "picker" && card.responseCapability === "not_resumable" ? (
            <p className="me-auto text-xs text-muted-foreground">
              {gt`This question can no longer be answered here. Open the thread.`}
            </p>
          ) : null}
          {props.ask && (
            <Button size={actionSize} variant="ghost-muted" onClick={() => props.ask?.(card)}>
              <MessageSquareIcon />
              {gt`Ask in thread`}
            </Button>
          )}
          {showDismiss ? (
            <Button
              size={actionSize}
              className="me-auto"
              variant="ghost-muted"
              data-testid="fork-bot-question-dismiss"
              disabled={!dismissable}
              onClick={dismissQuestion}
            >
              <T context="verb, drop a bot question without answering">Dismiss</T>
            </Button>
          ) : null}
          {snoozeControl}
          {taskActions ??
            (!single?.forkSignInInstanceId && (
              <Button
                size={actionSize}
                variant={ready && answerable ? "default" : "secondary"}
                disabled={!answerable || !ready}
                onClick={submit}
              >
                {questions.length === 0
                  ? choices.length > 0 && choices.every((choice) => choice.decision === "clarify")
                    ? gt`Reply to agent`
                    : gt`Submit`
                  : questions.length > 1
                    ? gt`Submit answers`
                    : gt`Submit answer`}
              </Button>
            ))}
        </footer>
      )}
    </article>
  );
}

function ItemSnoozeMenu(props: {
  entry: QueueEntry;
  disabled: boolean;
  size: "xs" | "sm-touch" | "sm";
}) {
  const snooze = useSnoozeItem(props.entry);
  return (
    <SnoozeMenu
      size={props.size}
      environmentId={props.entry.environmentId}
      disabled={props.disabled}
      snooze={snooze}
    />
  );
}

/** Asks the user put off: out of the cards and the counts until their time, or until woken. */
type SnoozedPicker = ForkBotQuestion & { readonly environmentId: EnvironmentId };
type SnoozedEntry = QueueEntry | SnoozedPicker | Draft;
function wakeTime(entry: SnoozedEntry) {
  if ("item" in entry) return entry.item.snoozedUntil ?? "";
  if ("questions" in entry) return entry.questions[0]?.forkSnoozedUntil ?? "";
  return entry.forkSnoozedUntil ?? "";
}
function SnoozedAsks(props: {
  readonly entries: ReadonlyArray<SnoozedEntry>;
  readonly now: string;
}) {
  const gt = useGT();
  return (
    <Collapsible data-testid="fork-bot-snoozed-asks">
      <CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronRightIcon className="size-3.5 transition-transform group-data-panel-open:rotate-90" />
        {gt({ context: "sidebar section" })`Snoozed`}
        <span className="ms-1 tabular-nums">{props.entries.length}</span>
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <ul className="mt-2 flex flex-col gap-1.5 text-xs text-muted-foreground">
          {props.entries.map((entry) =>
            "item" in entry ? (
              <SnoozedAsk key={forkBotItemKey(entry)} entry={entry} now={props.now} />
            ) : "questions" in entry ? (
              <li key={forkBotRequestKey(entry)} className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 wrap-anywhere">{entry.questions[0]?.question}</span>
                <ForkQuestionSnooze
                  environmentId={entry.environmentId}
                  threadId={entry.threadId}
                  request={entry}
                  wake={{ now: props.now, until: wakeTime(entry) }}
                />
              </li>
            ) : (
              <SnoozedDraft key={forkBotDraftKey(entry)} entry={entry} now={props.now} />
            ),
          )}
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  );
}

function SnoozedDraft(props: { readonly entry: Draft; readonly now: string }) {
  const { entry } = props;
  const Icon = COMMA_DRAFT_ICON[entry.platform];
  const label = entry.subject ? `${entry.recipientName} · ${entry.subject}` : entry.recipientName;
  return (
    <li data-testid="fork-bot-snoozed-draft" className="flex min-w-0 items-center gap-2">
      <Icon className="size-3.5 shrink-0" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <ForkDraftSnooze
        environmentId={entry.environmentId}
        draft={entry}
        wake={{ now: props.now, until: wakeTime(entry) }}
      />
    </li>
  );
}

function SnoozedAsk(props: { readonly entry: QueueEntry; readonly now: string }) {
  const { entry } = props;
  const messages = useMessages();
  const bot = useForkBot(entry.environmentId, entry.botId);
  const canOperate = useEnvironmentScope(entry.environmentId, AuthOrchestrationOperateScope);
  const snooze = useSnoozeItem(entry);
  return (
    <li data-testid="fork-bot-snoozed-ask" className="flex min-w-0 items-center gap-2">
      <ForkBotIcon bot={bot} className="size-3.5" />
      <span className="shrink-0 font-medium text-foreground/80">{entry.item.id}</span>
      <span className="min-w-0 flex-1 truncate">{entry.item.summary}</span>
      {entry.item.snoozedUntil === undefined ? null : (
        <span className="flex shrink-0 items-center gap-1 tabular-nums">
          <ClockIcon className="size-3" />
          {snoozeWakeLabel(entry.item.snoozedUntil, { now: props.now }, messages)}
        </span>
      )}
      <Button size="xs" variant="outline" disabled={!canOperate} onClick={() => snooze(null)}>
        <AlarmClockOffIcon />
        <T>Wake</T>
      </Button>
    </li>
  );
}

/** Decides logged before they carried a question: counted here, listed on demand. */
function OlderAsks(props: {
  readonly entries: ReadonlyArray<ForkBotQueueEntry & { readonly environmentId: EnvironmentId }>;
}) {
  const gt = useGT();
  const count = props.entries.length;
  return (
    <Collapsible data-testid="fork-bot-older-asks">
      <CollapsibleTrigger className="group flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ChevronRightIcon className="size-3.5 transition-transform group-data-panel-open:rotate-90" />
        {count === 1
          ? gt`1 older ask needs its bot to reframe it`
          : gt`${{ count }} older asks need their bot to reframe them`}
      </CollapsibleTrigger>
      <CollapsiblePanel>
        <ul className="mt-2 flex flex-col gap-1.5 text-xs text-muted-foreground">
          {props.entries.map((entry) => (
            <OlderAsk key={forkBotItemKey(entry)} entry={entry} />
          ))}
        </ul>
      </CollapsiblePanel>
    </Collapsible>
  );
}

function OlderAsk(props: {
  readonly entry: ForkBotQueueEntry & { readonly environmentId: EnvironmentId };
}) {
  const { entry } = props;
  const bot = useForkBot(entry.environmentId, entry.botId);
  return (
    <li className="flex min-w-0 items-center gap-2">
      <ForkBotIcon bot={bot} className="size-3.5" />
      <span className="shrink-0 font-medium text-foreground/80">{entry.item.id}</span>
      <span className="min-w-0 truncate">{entry.item.summary}</span>
    </li>
  );
}

function QuestionBlock(props: {
  readonly task: boolean;
  readonly due: React.ReactNode;
  readonly phone: boolean;
  readonly requestId: import("@t3tools/contracts").RuntimeRequestId | undefined;
  readonly question: OrchestrationV2UserInputQuestion;
  readonly draftId: DraftId;
  readonly draftIds: readonly DraftId[];
  readonly draft: PendingUserInputDraftAnswer | undefined;
  readonly disabled: boolean;
  readonly threadRef: ReturnType<typeof scopeThreadRef>;
  readonly onChange: (next: PendingUserInputDraftAnswer) => void;
}) {
  const { question, draft, disabled } = props;
  const gt = useGT();
  return (
    <fieldset
      aria-label={question.question}
      className="flex min-w-0 flex-col gap-3.5 md:gap-2 [&+fieldset]:mt-1 [&+fieldset]:border-t [&+fieldset]:pt-5 md:[&+fieldset]:pt-3"
      disabled={disabled}
    >
      <ForkDecisionPrompt
        due={props.due}
        requestId={props.requestId ?? question.id}
        kind={forkInboxKind({ questions: [question] })}
        question={question.question}
        context={question.forkContext}
        threadRef={props.threadRef}
      />
      {props.requestId && (
        <ForkPreparedAction
          threadRef={props.threadRef}
          requestId={props.requestId}
          question={question}
          disabled={disabled}
        />
      )}
      {props.requestId && (
        <ForkPriorDrafts
          threadRef={props.threadRef}
          requestId={props.requestId}
          question={question}
        />
      )}
      {question.forkSignInInstanceId && props.requestId && (
        <ForkInboxSignIn
          threadRef={props.threadRef}
          requestId={props.requestId}
          questionId={question.id}
          instanceId={question.forkSignInInstanceId}
        />
      )}
      {!question.forkSignInInstanceId && question.options.length > 0 && (
        <div className="-mx-1.5 flex flex-col">
          {recommendedFirst(question.options).map((option) => {
            const value = option.value ?? option.label;
            const selected = isPendingUserInputOptionSelected(question, draft, value);
            return (
              <button
                key={value}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  props.onChange(togglePendingUserInputOptionSelection(question, draft, value))
                }
                className={optionClassName(selected)}
              >
                <span className="pointer-events-none flex h-5 shrink-0 items-center">
                  {question.multiSelect ? (
                    <CheckboxMark checked={selected} variant="contrast" />
                  ) : (
                    <OptionRadio checked={selected} />
                  )}
                </span>
                <ForkDecisionOption option={option} dense={!props.phone} />
              </button>
            );
          })}
        </div>
      )}
      {question.forkSignInInstanceId || question.allowCustomAnswer === false ? null : (
        <ForkInboxComposer
          compact
          draftId={props.draftId}
          draftIds={props.draftIds}
          environmentId={props.threadRef.environmentId}
          threadId={props.threadRef.threadId}
          disabled={disabled}
          ariaLabel={gt`Other answer for ${{ header: question.header }}`}
          placeholder={props.task ? gt`Reply to agent` : gt`Write your own answer`}
          value={draft?.customAnswer ?? ""}
          onChange={(value) =>
            props.onChange(setPendingUserInputCustomAnswer(question, draft, value))
          }
        />
      )}
    </fieldset>
  );
}

const optionClassName = (selected: boolean) =>
  cn(
    "flex w-full items-start gap-2.5 rounded-md px-1.5 py-2 text-start outline-none md:gap-2 md:py-1 transition-colors focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-primary/25 disabled:cursor-not-allowed disabled:opacity-50",
    selected ? "text-foreground" : "text-foreground/70 hover:bg-muted/30",
  );

/** A Comma draft the bot wrote: its text to edit, and whether it goes out with the card. */
function DraftBlock(props: {
  readonly draft: Draft;
  readonly draftId: DraftId;
  readonly draftIds: readonly DraftId[];
  readonly choice: ForkBotDraftChoice;
  readonly disabled: boolean;
}) {
  const { draft, choice } = props;
  const gt = useGT();
  const clarificationRef = useRef<HTMLDivElement>(null);
  const Icon = COMMA_DRAFT_ICON[draft.platform];
  const name = draft.recipientName;
  const failed = draft.draftDelivery?.state === "failed";
  const options: ReadonlyArray<{
    readonly decision: ForkBotDraftDecision;
    readonly label: string;
    readonly description?: string;
    readonly testId?: string;
  }> = [
    { decision: "send", label: failed ? gt`Try again` : gt`Send` },
    { decision: "discard", label: gt`Don't send` },
    {
      decision: "clarify",
      label: gt`Reply to agent`,
      description: gt`Do not send; ask the bot to revise or clarify`,
      testId: "fork-bot-draft-decision-clarify",
    },
  ];
  return (
    <fieldset
      data-testid="fork-bot-draft"
      className="flex min-w-0 flex-col gap-1.5 not-first:border-t not-first:pt-3"
      disabled={props.disabled}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Badge variant="outline" size="sm" className="shrink-0">
          {gt`Draft`}
        </Badge>
        <Icon className="size-4 shrink-0" />
        <div className="flex min-w-0 flex-col wrap-anywhere">
          <span className="text-sm font-medium md:text-xs">{name}</span>
          {draft.recipientAddress !== "" && draft.recipientAddress !== name ? (
            <span className="text-xs text-muted-foreground tabular-nums">
              {draft.recipientAddress}
            </span>
          ) : null}
        </div>
        <Button
          size="xs"
          variant="ghost-muted"
          className="ms-auto shrink-0"
          render={<a href={draft.url} target="_blank" rel="noopener noreferrer" />}
        >
          <span className="max-sm:sr-only">{gt`Open in Comma`}</span>
          <ArrowUpRightIcon aria-hidden />
        </Button>
        <ForkRequestId id={draft.turnItemId} />
      </div>
      {failed ? null : <ForkDraftConversation draft={draft} />}
      {draft.subject === undefined ? null : (
        <label className="flex flex-col gap-1 text-sm text-muted-foreground md:text-xs">
          {gt`Subject:`}
          <Input
            value={choice.subject ?? draft.subject}
            onChange={(event) =>
              setForkBotDraftChoice(draft, { subject: event.currentTarget.value, decision: null })
            }
          />
        </label>
      )}
      <Textarea
        aria-label={gt`Message to ${{ name }}`}
        value={choice.text}
        onChange={(event) =>
          setForkBotDraftChoice(draft, { text: event.currentTarget.value, decision: null })
        }
      />
      {draft.attachments.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {draft.attachments.map((file) => (
            <span
              key={file}
              className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs text-muted-foreground"
            >
              <PaperclipIcon className="size-3" aria-hidden />
              {file}
            </span>
          ))}
        </div>
      ) : null}
      <CommaDraftNotes draft={draft} />
      <div className="-mx-1.5 flex flex-col">
        {options.map((option) => {
          const selected = choice.decision === option.decision;
          return (
            <button
              key={option.decision}
              type="button"
              aria-pressed={selected}
              data-testid={option.testId}
              onClick={() => {
                setForkBotDraftChoice(draft, { decision: option.decision });
                if (option.decision === "clarify") {
                  clarificationRef.current?.querySelector<HTMLElement>('[role="textbox"]')?.focus();
                }
              }}
              className={optionClassName(selected)}
            >
              <span className="pointer-events-none flex h-5 shrink-0 items-center">
                <OptionRadio checked={selected} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="text-sm font-medium md:text-xs">{option.label}</span>
                {option.description === undefined ? null : (
                  <span className="text-2xs text-secondary-label wrap-anywhere">
                    {option.description}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      <div ref={clarificationRef} data-testid="fork-bot-draft-clarification">
        <ForkInboxComposer
          compact
          draftId={props.draftId}
          draftIds={props.draftIds}
          environmentId={draft.environmentId}
          threadId={ThreadId.make(draft.threadId)}
          disabled={props.disabled}
          ariaLabel={gt`Message the agent about draft to ${{ name }}`}
          placeholder={gt`Message the agent instead…`}
          value={choice.clarification}
          onAttach={() => setForkBotDraftChoice(draft, { decision: "clarify" })}
          onChange={(clarification) =>
            setForkBotDraftChoice(draft, {
              clarification,
              ...(clarification.trim().length > 0 ? { decision: "clarify" } : {}),
            })
          }
        />
      </div>
    </fieldset>
  );
}
