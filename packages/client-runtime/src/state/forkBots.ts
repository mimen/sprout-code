import { scopeThreadRef } from "../environment/scoped.ts";
import type { PendingUserInputDraftAnswer } from "./pendingUserInput.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import { msg } from "gt-i18n";
import type { M } from "gt-i18n";
import {
  RuntimeRequestId,
  type ForkBotQuestion,
  type ForkBotQuestionsInput,
  ForkBotQuestionsError,
  type ForkBotAskItem,
  type ForkBotItem,
  isForkBotAskItem,
  forkBotResolution,
  isForkBotItemSnoozed,
  type ForkBotDraft,
  type ForkCommaDraftAction,
  type ForkCommaDraftActResult,
  type ForkCommaDraftDelivery,
  type ForkCommaDraftMoved,
  type ForkCommaDraftPlatform,
  type ForkCommaDraftStatus,
  forkCommaDraftState,
  type OrchestrationV2TurnItem,
  type ForkBotQueueEntry,
  type ScopedThreadRef,
  type TurnItemId,
  type EnvironmentId,
  type ServerSettings,
  WS_METHODS,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import { currentSession, requestInSession } from "../rpc/client.ts";
import { Atom, AsyncResult } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

export function createForkInboxAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
  shells: Atom.Atom<readonly EnvironmentThreadShell[]>,
  settingsValueAtom?: (environmentId: EnvironmentId) => Atom.Atom<ServerSettings | null>,
) {
  const botIdsKeyAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get) => {
      const ids = new Set<string>();
      for (const thread of get(shells)) {
        if (thread.environmentId === environmentId && thread.botId) ids.add(thread.botId);
      }
      return [...ids].sort().join(",");
    }),
  );

  const botReportsKeyAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get) =>
      get(shells)
        .filter((thread) => thread.environmentId === environmentId && thread.botId)
        .map(
          (thread) =>
            // The snoozes too: snoozing or waking an ask leaves `reportedAt` as the bot set it.
            `${thread.id}:${thread.botReport?.reportedAt ?? ""}:${thread.botReport?.asks ?? 0}:${thread.botReport?.owed ?? 0}:${thread.archivedAt === null ? "" : "a"}:${thread.settledOverride ?? ""}:${thread.botReport?.snoozes?.map((snooze) => snooze.until).join("|") ?? ""}`,
        )
        .sort()
        .join(","),
    ),
  );

  const inboxEnvironmentIdsAtom = Atom.make((get) =>
    [...new Set(get(shells).map((thread) => thread.environmentId))].sort().join(","),
  );
  // A draft can close after its run ends. Track the latest shell change even
  // for idle threads, without building a sorted string of the whole workspace.
  const botPickersKeyAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get) => {
      let latest = "";
      let count = 0;
      const active = [];
      for (const thread of get(shells)) {
        if (thread.environmentId !== environmentId || thread.archivedAt !== null) continue;
        count++;
        if (thread.updatedAt > latest) latest = thread.updatedAt;
        if (thread.hasPendingUserInput || thread.runtime?.activeRunId != null) {
          active.push([
            thread.id,
            thread.updatedAt,
            thread.pendingUserInputAt,
            thread.runtime?.activeRunId,
          ]);
        }
      }
      return JSON.stringify([count, latest, active]);
    }),
  );

  // Only what bots do changes the Inbox, and a thread the user took a request into finishing.
  const inboxKeyAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get) => {
      // By time, not by count: a thread reads as settled or reopened here before its server has done
      // it, and only the server's own time says that a new read will find it so.
      let moved = 0;
      let latest = "";
      let count = 0;
      for (const thread of get(shells)) {
        if (thread.environmentId !== environmentId) continue;
        const movedAt =
          thread.archivedAt ??
          (thread.settledOverride === "settled" ? thread.settledAt : thread.unsettledAt);
        if (movedAt) moved += Date.parse(movedAt);
        if (!thread.botId || thread.archivedAt !== null) continue;
        count++;
        if (thread.updatedAt > latest) latest = thread.updatedAt;
      }
      const updates = get(shells).flatMap((thread) =>
        thread.environmentId === environmentId && thread.botReport?.updateCount
          ? [`${thread.id}:${thread.botReport.updateCount}`]
          : [],
      );
      return JSON.stringify([
        [moved, count, latest],
        updates,
        get(botReportsKeyAtom(environmentId)),
      ]);
    }),
  );

  const refreshKeyAtom = Atom.family((environmentId: EnvironmentId) =>
    Atom.make((get) => {
      const directory = settingsValueAtom
        ? (get(settingsValueAtom(environmentId))?.forkBotsDirectory ?? "")
        : "";
      return `${directory}\n${get(botIdsKeyAtom(environmentId))}`;
    }).pipe(Atom.withLabel(`environment-data:fork-bots:refresh-key:${environmentId}`)),
  );
  const queries = {
    list: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:fork-bots:list",
      tag: WS_METHODS.forkBotsList,
      refreshTrigger: ({ environmentId }) => refreshKeyAtom(environmentId),
    }),
    queue: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:fork-bots:queue",
      tag: WS_METHODS.forkBotQueue,
      refreshTrigger: ({ environmentId }) => botReportsKeyAtom(environmentId),
    }),
    inboxList: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:fork-inbox:list",
      tag: WS_METHODS.forkInboxList,
      refreshTrigger: ({ environmentId }) => inboxKeyAtom(environmentId),
    }),
    inboxItem: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:fork-inbox:item",
      tag: WS_METHODS.forkInboxItem,
      refreshTrigger: ({ environmentId }) => inboxKeyAtom(environmentId),
    }),
    inboxHistory: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:fork-inbox:history",
      tag: WS_METHODS.forkInboxHistory,
      refreshTrigger: ({ environmentId }) => inboxKeyAtom(environmentId),
    }),
    questions: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:fork-bots:questions",
      tag: WS_METHODS.forkBotQuestions,
      execute: Effect.fn("ForkInbox.read")(function* () {
        const session = yield* currentSession();
        const read = (after?: ForkBotQuestionsInput["after"]) =>
          requestInSession(session, WS_METHODS.forkBotQuestions, {
            paged: true,
            ...(after && { after }),
          });
        let page = yield* read();
        if (!page.next) return page;
        const secretItems = [...(page.secretItems ?? [])];
        // A legacy question can own drafts from another page. Publish the complete group at once.
        const questions = [...page.questions];
        const drafts = [...page.drafts];
        const secretThreads = [...(page.secretThreads ?? [])];
        while (page.next) {
          const cursor = page.next;
          page = yield* read(cursor);
          if (
            page.next &&
            ((page.next.questions &&
              (!cursor.questions ||
                page.next.questions.requestId === cursor.questions.requestId)) ||
              (page.next.drafts &&
                (!cursor.drafts || page.next.drafts.turnItemId === cursor.drafts.turnItemId)) ||
              (page.next.secrets && (!cursor.secrets || page.next.secrets === cursor.secrets)))
          )
            return yield* new ForkBotQuestionsError({
              message: "Inbox pagination did not advance.",
            });
          questions.push(...page.questions);
          drafts.push(...page.drafts);
          secretItems.push(...(page.secretItems ?? []));
          secretThreads.push(...(page.secretThreads ?? []));
        }
        return { questions, drafts, secretThreads, secretItems };
      }),
      refreshTrigger: ({ environmentId }) => botPickersKeyAtom(environmentId),
    }),
  };
  const botQuestionsAtom = Atom.family((environmentIds: string) =>
    Atom.make((get) => {
      let pending = false;
      const secretThreads: ScopedThreadRef[] = [];
      const secretItems: (ScopedThreadRef & { readonly turnItemId?: TurnItemId })[] = [];
      const questions: Array<ForkBotQuestion & { readonly environmentId: EnvironmentId }> = [];
      const drafts: Array<ForkBotDraft & { readonly environmentId: EnvironmentId }> = [];
      const items: Array<ForkBotQueueEntry & { readonly environmentId: EnvironmentId }> = [];
      for (const id of environmentIds.split(",").filter(Boolean)) {
        const environmentId = id as EnvironmentId;
        const result = get(queries.questions({ environmentId, input: {} }));
        pending ||= result._tag === "Initial";
        const value = AsyncResult.getOrElse(result, () => null);
        const indexed = new Set(value?.secretItems?.map((item) => item.threadId));
        for (const item of value?.secretItems ?? [])
          secretItems.push({
            ...scopeThreadRef(environmentId, item.threadId),
            turnItemId: item.turnItemId,
          });
        for (const tid of value?.secretThreads ?? []) {
          const ref = scopeThreadRef(environmentId, tid);
          secretThreads.push(ref);
          if (!indexed.has(tid)) secretItems.push(ref);
        }
        for (const question of value?.questions ?? [])
          questions.push({ ...question, environmentId });
        for (const draft of value?.drafts ?? []) drafts.push({ ...draft, environmentId });
        const queue = get(queries.queue({ environmentId, input: {} }));
        for (const entry of AsyncResult.getOrElse(queue, () => null)?.entries ?? []) {
          items.push({ ...entry, environmentId });
        }
      }
      return { pending, questions, drafts, items, secretThreads, secretItems };
    }),
  );

  const inboxAtom = Atom.make((get) => get(botQuestionsAtom(get(inboxEnvironmentIdsAtom))));
  return { ...queries, inboxAtom, inboxEnvironmentIdsAtom };
}

/** Text sent to a bot when the user drops a question from the questions view without answering. */
export const FORK_BOT_DISMISS_TEXT = "Dismissed (user chose not to answer; drop this item)";

/** The line that answers a logged ask: the bot reads which item it settles from the id. */
export function forkBotItemAnswer(id: string, answer: string | readonly string[]) {
  return `${id}: ${typeof answer === "string" ? answer.trim() : answer.join(", ")}`;
}

export function forkTaskAnswer(reply: string, done: boolean) {
  return done ? ["Done", reply.trim()].filter(Boolean).join("\n") : reply.trim();
}

export function forkBotTaskAnswer(id: string, reply: string, done: boolean) {
  return forkBotItemAnswer(id, forkTaskAnswer(reply, done));
}

/** The line that dismisses a logged ask without answering it. */
export function forkBotItemDismiss(id: string) {
  return forkBotItemAnswer(id, FORK_BOT_DISMISS_TEXT);
}

/** The bot T3 opens to at launch when no thread was asked for. */
const FORK_LAUNCH_BOT_ID = "chief-of-staff";

/** The launch bot's thread, preferring the primary environment's. */
export function forkLaunchBotThread<
  T extends { readonly environmentId: EnvironmentId; readonly botId: string | null },
>(threads: ReadonlyArray<T>, primaryEnvironmentId: EnvironmentId | null): T | null {
  const own = threads.filter((thread) => thread.botId === FORK_LAUNCH_BOT_ID);
  return own.find((thread) => thread.environmentId === primaryEnvironmentId) ?? own[0] ?? null;
}

export type ForkLaunchBotPhase = "pending" | "opening" | "done";

/**
 * Open the chief thread, give up, or keep waiting. An empty catalog still reports shells
 * bootstrapped, because there is no environment left to wait on. That is not a settled list.
 */
export function decideForkLaunchBot(input: {
  readonly phase: ForkLaunchBotPhase;
  readonly bootstrapped: boolean;
  readonly catalogSettled: boolean;
  readonly hasTarget: boolean;
}): ForkLaunchBotPhase {
  if (input.phase !== "pending" || !input.bootstrapped || !input.catalogSettled) return input.phase;
  return input.hasTarget ? "opening" : "done";
}

/** Hold the index draft while this launch might still open the chief thread. */
export function forkLaunchBotHold(input: {
  readonly phase: ForkLaunchBotPhase;
  readonly bootstrapped: boolean;
  readonly catalogSettled: boolean;
  readonly hasTarget: boolean;
}): boolean {
  if (input.phase !== "pending") return input.phase === "opening";
  if (!input.bootstrapped || !input.catalogSettled) return true;
  return input.hasTarget;
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a picker names the item by id, so "ADS-3" matches "ADS-3: ship it?" but not "ADS-30". */
export function pickerNamesItem(
  picker: {
    readonly questions: ReadonlyArray<{
      readonly header: string;
      readonly question: string;
      readonly forkRevision?: number | undefined;
      readonly forkReportItemId?: string | undefined;
    }>;
  },
  id: string,
): boolean {
  const pattern = new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(id)}(?![A-Za-z0-9])`);
  return picker.questions.some((question) =>
    question.forkRevision
      ? question.forkReportItemId === id
      : pattern.test(question.header) || pattern.test(question.question),
  );
}

/** Preserve drafts across snoozes, but never apply them to changed options under the same id. */
export const forkBotItemKey = (entry: {
  readonly environmentId: string;
  readonly threadId: string;
  readonly item: ForkBotItem;
}) =>
  [entry.environmentId, entry.threadId, entry.item.id, forkBotResolution(entry.item).revision].join(
    "\n",
  );

// A provider owns these waits. Only its roster can complete them, and no command
// or sign-in URL should be copied into a second, answerable request.
export function forkBackgroundActions(
  thread: Pick<
    EnvironmentThreadShell,
    "environmentId" | "id" | "archivedAt" | "pendingBackgroundTasks"
  >,
) {
  const { environmentId, id: threadId } = thread;
  if (thread.archivedAt !== null || !thread.pendingBackgroundTasks?.length) return [];
  const seen = new Set<string>();
  return thread.pendingBackgroundTasks.flatMap((task) => {
    if (
      !task.needsUserAction ||
      (task.sourceThreadId && task.sourceThreadId !== threadId) ||
      seen.has(task.taskId)
    )
      return [];
    seen.add(task.taskId);
    const label = task.description?.trim();
    const command = task.command?.trim();
    return [
      {
        environmentId,
        threadId,
        taskId: task.taskId,
        requestId: RuntimeRequestId.make(
          "fork:wait:" + JSON.stringify([environmentId, threadId, task.runId, task.taskId]),
        ),
        description:
          label && !(command && label.includes(command)) && !label.includes("://") ? label : null,
        createdAt: task.needsUserActionAt,
      },
    ];
  });
}
export type ForkBackgroundAction = ReturnType<typeof forkBackgroundActions>[number];

type InboxEntry = ForkBotQueueEntry & { readonly environmentId: EnvironmentId };
type Task = InboxEntry & {
  readonly item: ForkBotAskItem | (ForkBotItem & { readonly kind: "do" });
};
export function forkInboxTasks(
  inbox: {
    readonly questions: readonly (ForkBotQuestion & { readonly environmentId: EnvironmentId })[];
    readonly items: readonly InboxEntry[];
  },
  nowMs: number,
) {
  return inbox.items.filter(
    (entry): entry is Task =>
      (entry.item.kind === "do" || isForkBotAskItem(entry.item)) &&
      !isForkBotItemSnoozed(entry.item, nowMs) &&
      !inbox.questions.some(
        (picker) =>
          picker.threadId === entry.threadId &&
          picker.environmentId === entry.environmentId &&
          pickerNamesItem(picker, entry.item.id),
      ),
  );
}

export function isForkCommaDraftSnoozed(
  draft: { readonly forkSnoozedUntil?: string | null | undefined },
  nowMs: number,
): boolean {
  return typeof draft.forkSnoozedUntil === "string" && Date.parse(draft.forkSnoozedUntil) > nowMs;
}

// The native Inbox pages each draft separately and needs snoozed threads to offer Wake.
export function forkInboxRows(
  threads: readonly EnvironmentThreadShell[],
  inbox: Atom.Type<ReturnType<typeof createForkInboxAtoms>["inboxAtom"]>,
  nowMs: number,
) {
  const counts = new Map<string, number>();
  const key = (environmentId: string, threadId: string) =>
    JSON.stringify([environmentId, threadId]);
  const waiting = new Set<string>();
  const record = (
    entry: { readonly environmentId: string; readonly threadId: string },
    snoozed: boolean,
  ) => {
    const id = key(entry.environmentId, entry.threadId);
    waiting.add(id);
    if (!snoozed) counts.set(id, (counts.get(id) ?? 0) + 1);
  };
  for (const draft of inbox.drafts) record(draft, isForkCommaDraftSnoozed(draft, nowMs));
  for (const entry of [...inbox.secretItems, ...forkInboxTasks(inbox, nowMs)]) record(entry, false);
  for (const question of inbox.questions) {
    const until = question.questions[0]?.forkSnoozedUntil;
    record(question, Boolean(until && Date.parse(until) > nowMs));
  }
  for (const { environmentId, threadId, item } of inbox.items) {
    if (isForkBotItemSnoozed(item, nowMs)) waiting.add(key(environmentId, threadId));
  }
  const inboxCount = (thread: EnvironmentThreadShell) =>
    (counts.get(key(thread.environmentId, thread.id)) ?? 0) + forkBackgroundActions(thread).length;
  let total = 0;
  const waitingThreads = threads.filter((thread) => {
    if (thread.archivedAt !== null) return false;
    const count = inboxCount(thread);
    total += count;
    return (
      count > 0 || thread.hasPendingUserInput || waiting.has(key(thread.environmentId, thread.id))
    );
  });
  return { inboxCount, waitingThreads, total };
}

const FORK_BOT_DRAFT_PLATFORM_LABELS: Readonly<Record<string, string>> = {
  imessage: "iMessage",
  slack: "Slack",
  gmail: "Gmail",
};

export interface ForkBotDraftClarificationSource {
  readonly recipientName: string;
  readonly recipientAddress?: string | undefined;
  readonly platform: string;
  readonly note?: string | undefined;
  readonly subject?: string | undefined;
}

export function forkBotDraftClarificationMessage(
  draft: ForkBotDraftClarificationSource,
  clarification: string,
): string {
  const recipient = draft.recipientName.trim() || draft.recipientAddress?.trim() || "recipient";
  const platform = FORK_BOT_DRAFT_PLATFORM_LABELS[draft.platform.trim()] ?? draft.platform.trim();
  const qualifiers = [platform, draft.note?.trim(), draft.subject?.trim()].filter(
    (entry): entry is string => entry !== undefined && entry.length > 0,
  );
  const qualifierText = qualifiers.length > 0 ? ` (${qualifiers.join(", ")})` : "";
  // oxlint-disable-next-line t3code/no-untranslated-copy, t3code/no-em-dash-copy -- message sent to the bot thread, not UI copy
  return `Draft to ${recipient}${qualifierText} — do not send yet: ${clarification.trim()}`;
}

/** The one line a closed draft card shows. */
export function commaDraftClosedLabel(
  card: {
    readonly draftStatus: ForkCommaDraftStatus;
    readonly draftDelivery?: ForkCommaDraftDelivery | undefined;
    readonly repliedAt?: number | undefined;
    readonly platform: ForkCommaDraftPlatform;
    readonly recipientName: string;
  },
  resolve: M,
): string {
  const name = card.recipientName;
  switch (forkCommaDraftState(card)) {
    case "sending":
      return resolve(msg`Sending to ${{ name }}`);
    case "delivered":
      return resolve(msg`Delivered to ${{ name }}`);
    case "unknown":
      return resolve(msg("Couldn't confirm this was sent"));
    case "replied":
      return resolve(msg`You replied in ${{ app: COMMA_APP[card.platform] }}`);
    case "replaced":
      return resolve(msg("Replaced by a newer draft"));
    case "discarded":
      return resolve(msg`Discarded draft to ${{ name }}`);
    case "open":
    case "failed":
    case "sent":
      return resolve(msg`Sent to ${{ name }}`);
  }
}

const COMMA_APP = { imessage: "Messages", slack: "Slack", gmail: "Gmail" } as const;

/** Why the last send failed, in plain words. Comma's own reason can be a platform's raw error. */
export function commaDraftFailureLine(
  card: {
    readonly draftDelivery?: ForkCommaDraftDelivery | undefined;
    readonly platform: ForkCommaDraftPlatform;
  },
  resolve: M,
): string | null {
  if (card.draftDelivery?.state !== "failed") return null;
  switch (card.draftDelivery.reason) {
    case "Nothing picked it up in time":
      return resolve(msg("This wasn't sent. Comma couldn't start sending it in time."));
    case "Messages could not deliver it":
      return resolve(msg("This wasn't delivered. Messages couldn't reach them."));
    default:
      return resolve(msg`This wasn't sent. ${{ app: COMMA_APP[card.platform] }} didn't accept it.`);
  }
}

/** The quiet line on an open draft whose conversation moved on. */
export function commaDraftMovedLine(
  moved: ForkCommaDraftMoved | undefined,
  resolve: M,
): string | null {
  if (moved === undefined) return null;
  if (moved.by === "me") return resolve(msg("You replied here after this was written"));
  return moved.senderName
    ? resolve(msg`${{ name: moved.senderName }} wrote again after this was written`)
    : resolve(msg("Someone wrote again after this was written"));
}

type CommaDraftItem = Pick<
  Extract<OrchestrationV2TurnItem, { readonly type: "comma_draft" }>,
  "threadId" | "id" | "draftId" | "draftUpdatedAt" | "recipientAddress" | "subject" | "text"
>;
const draftBusy = Atom.family((_key: string) => Atom.make(false));
type DraftEdit = {
  readonly version: number;
  readonly savedVersion?: number;
  readonly text: string;
  readonly subject: string;
  readonly originalSubject: string | undefined;
};
const draftEdits = Atom.family((_key: string) =>
  Atom.make<DraftEdit | null>(null).pipe(Atom.setIdleTTL(30 * 60_000)),
);

export function commaDraftFields(item: CommaDraftItem, edit: DraftEdit | null) {
  // Comma saves the body on blur, but accepts a subject edit only at send time.
  if (
    edit &&
    edit.originalSubject === item.subject &&
    (edit.version === item.draftUpdatedAt ||
      (edit.savedVersion === item.draftUpdatedAt && edit.text === item.text))
  ) {
    return { text: edit.text, subject: edit.subject };
  }
  return { text: item.text, subject: item.subject ?? "" };
}

export function commaDraftBusy(environmentId: EnvironmentId, item: CommaDraftItem) {
  return draftBusy(JSON.stringify([environmentId, item.threadId, item.id]));
}

export function commaDraftEdits(environmentId: EnvironmentId, item: CommaDraftItem) {
  return draftEdits(
    JSON.stringify([environmentId, item.threadId, item.id, item.draftId, item.recipientAddress]),
  );
}

export function commaDraftEdit(
  item: CommaDraftItem,
  patch: { text: string } | { subject: string },
  previous: DraftEdit | null,
): DraftEdit {
  return {
    version: item.draftUpdatedAt,
    originalSubject: item.subject,
    ...commaDraftFields(item, previous),
    ...patch,
  };
}

export function commaDraftAfterAction(
  item: CommaDraftItem,
  action: ForkCommaDraftAction,
  result: ForkCommaDraftActResult,
  edit: DraftEdit | null,
): DraftEdit | null {
  if (!edit || (edit.version !== item.draftUpdatedAt && edit.savedVersion !== item.draftUpdatedAt))
    return edit;
  // With `moved`, nothing was sent and the card is still open on the same draft.
  if (result.outcome === "snoozed" || result.moved !== undefined) return edit;
  if (result.outcome !== "saved") return null;
  const saved = result.savedVersion;
  if (saved?.draftId !== item.draftId || action.type !== "save" || action.text !== edit.text)
    return edit;
  return { ...edit, savedVersion: saved.draftUpdatedAt };
}

// Both clients encode [requestId, questionId] as a URI component. Verify the whole
// client-specific key before offering a file, even if two threads use the same revision.
export function forkAttachmentQuestionId(source: string, key: (questionId: string) => string) {
  const id = /(decision-[1-9]\d*)%22%5D$/.exec(source)?.[1];
  return id && source === key(id) ? id : undefined;
}

export function forkPriorDrafts(
  revision: number | undefined,
  drafts: Readonly<Record<string, PendingUserInputDraftAnswer>>,
  attachmentQuestionIds: readonly string[] = [],
): readonly { questionId: string; revision: number; draft: PendingUserInputDraftAnswer }[] {
  if (!revision || revision < 2) return [];
  const attachments = new Set(attachmentQuestionIds);
  return [...new Set([...Object.keys(drafts), ...attachments])]
    .flatMap((questionId) => {
      const match = /^decision-([1-9]\d*)$/.exec(questionId);
      const prior = Number(match?.[1]);
      if (!match || prior >= revision) return [];
      const draft = drafts[questionId] ?? {};
      if (
        !draft.customAnswer?.trim() &&
        !draft.selectedOptionValues?.length &&
        !draft.attachmentCount &&
        !attachments.has(questionId)
      )
        return [];
      return [{ questionId, revision: prior, draft }];
    })
    .sort((a, b) => b.revision - a.revision);
}

/** The composer's question button sends `/q`, a Claude Code skill; in a bot's thread, `/here` starts a session with the bot. */
export function forkQuestionsPrompt(botId: string | null | undefined) {
  return botId ? "/here" : "/q";
}
