import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  commaDraftMovedLine,
  FORK_BOT_DISMISS_TEXT,
} from "@t3tools/client-runtime/state/fork-bots";
import {
  type ForkInboxEntry,
  type ForkInboxUpdateEntry,
  forkInboxVersionId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import {
  type ChatAttachment,
  type ForkCommaDraftAction,
  type OrchestrationV2TurnItem,
  type ProviderUserInputAnswers,
  forkInboxReply,
  type RuntimeRequestId,
  type ThreadId,
  type UserInputAttachments,
} from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";

import { newMessageId, newThreadId } from "../../lib/utils";
import { readThreadShell } from "../../state/entities";
import {
  inboxThreadRef,
  inboxUpdateEntryId,
  readForkInboxItem,
  refreshForkInbox,
} from "../../state/forkInbox";
import { serverEnvironment } from "../../state/server";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import { commaDraftFailureMessage } from "../chat/CommaDraftCard";
import { settleSentAnswer } from "../chat/forkQuestionDrafts";
import { toastManager } from "../ui/toast";
import { type InboxSubmissionKind, inboxSubmissions } from "./inboxSession";

export type InboxQuestionItem = Extract<OrchestrationV2TurnItem, { type: "user_input_request" }>;
export type InboxDraftItem = Extract<OrchestrationV2TurnItem, { type: "comma_draft" }>;
export type InboxSecretItem = Extract<OrchestrationV2TurnItem, { type: "secret_request" }>;

/** What a new thread needs to know, with the bot's words marked as the bot's. */
export function forkInboxThreadBrief(title: string, bot: string, item: OrchestrationV2TurnItem) {
  const said =
    item.type === "user_input_request"
      ? item.questions.flatMap((question) => [
          question.question,
          question.forkContext ?? "",
          question.options.map((option) => `- ${option.label}: ${option.description}`).join("\n"),
        ])
      : item.type === "comma_draft"
        ? [`Draft to ${item.recipientName}:`, item.text, item.forkContext ?? ""]
        : item.type === "secret_request"
          ? [
              `It asks for a secret: ${item.label}`,
              item.reason,
              "Never ask for the value in chat. I enter it on the bot's own card.",
            ]
          : [];
  return [
    `I'm taking this over from the ${bot} bot: ${title}`,
    "Read what it wrote below and anything it links to. Tell me in a few lines where this stands, then wait for me before you do anything.",
    `From ${bot}:`,
    ...said,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export interface PreparedAnswer {
  readonly answers: ProviderUserInputAnswers;
  readonly attachmentsByQuestionId?: UserInputAttachments;
}
type Prepare<T> = () => Promise<T | { readonly error: string }>;

const QUIET = { reportFailure: false } as const;

/** What a message about an entry needs of it, open or closed. */
export type InboxSubject = Pick<
  ForkInboxEntry,
  "environmentId" | "threadId" | "key" | "version" | "title"
>;

/**
 * What the user can do to an Inbox entry. Everything names the request and version on screen, and the
 * server refuses it once that is no longer the open one, so an answer lands once or comes back.
 */
export function useInboxActions() {
  const gt = useGT();
  const m = useMessages();
  const navigate = useNavigate();
  const respond = useOrchestrationCommand(threadEnvironment.respondToUserInput, QUIET);
  const dismiss = useOrchestrationCommand(threadEnvironment.dismissUserInput, QUIET);
  const snoozeQuestion = useOrchestrationCommand(threadEnvironment.snoozeUserInput);
  const snoozeItem = useOrchestrationCommand(threadEnvironment.snoozeBotItem);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, QUIET);
  const actOnInbox = useOrchestrationCommand(threadEnvironment.actOnInbox, QUIET);
  const actOnDraft = useAtomCommand(serverEnvironment.actOnCommaDraft, {
    label: "act on comma draft",
    reportFailure: false,
  });

  const answerSecret = useAtomCommand(serverEnvironment.answerSecretRequest, {
    label: "answer secret request",
    reportFailure: false,
  });
  const scheduleTask = useAtomCommand(serverEnvironment.upsertScheduledTask, {
    label: "schedule a bot wake",
    reportFailure: false,
  });

  const failed = gt`Failed to send the answer.`;
  /** Why a command did not go through, or null when it did. */
  const failure = (result: Parameters<typeof isAtomCommandInterrupted>[0]) =>
    result._tag === "Success" || isAtomCommandInterrupted(result)
      ? null
      : (thrownErrorMessage(squashAtomCommandFailure(result), m) ?? failed);

  const tellFailure = (title: string, description: string) =>
    toastManager.add({ type: "error", title: gt`Not sent: ${{ title }}`, description });

  const submit = (
    entry: InboxSubject,
    kind: InboxSubmissionKind,
    send: () => Promise<string | null>,
    staysOpen = false,
  ) =>
    inboxSubmissions.submit({
      kind,
      staysOpen,
      label: entry.title,
      closes: [forkInboxVersionId(entry)],
      dispatch: async () => {
        const error = await send().catch(
          (cause: unknown) => thrownErrorMessage(cause, m) ?? failed,
        );
        await refreshForkInbox(entry.environmentId);
        // The user has moved on, and a changed entry comes back as another version of itself.
        if (error !== null) tellFailure(entry.title, error);
        return error;
      },
    });

  const message = async (
    entry: Pick<ForkInboxEntry, "environmentId" | "threadId">,
    text: string,
    attachments: readonly ChatAttachment[] = [],
  ) => {
    const thread = readThreadShell(inboxThreadRef(entry));
    if (!thread) return gt`Thread unavailable`;
    return failure(
      await startTurn({
        environmentId: entry.environmentId,
        input: {
          threadId: entry.threadId,
          message: { messageId: newMessageId(), role: "user", text, attachments },
          runtimeMode: thread.runtimeMode,
          interactionMode: thread.interactionMode,
          dispatchMode: "auto",
        },
      }),
    );
  };

  const declineSecret = async (
    environmentId: ForkInboxEntry["environmentId"],
    item: InboxSecretItem,
  ) =>
    failure(
      await answerSecret({
        environmentId,
        input: { threadId: item.threadId, turnItemId: item.id, answer: { type: "decline" } },
      }),
    );

  /**
   * A bot waits only so long for a secret, so putting it off closes this card and wakes the bot at
   * that time to ask again. The wake is set first: without it, nothing would.
   */
  const putOffSecret = async (entry: ForkInboxEntry, item: InboxSecretItem, until: string) => {
    const thread = readThreadShell(inboxThreadRef(entry));
    if (!thread) return gt`Thread unavailable`;
    const label = item.label.replace(/\s+/g, " ");
    const scheduled = failure(
      await scheduleTask({
        environmentId: entry.environmentId,
        input: {
          title: gt`Ask again: ${{ label }}`,
          prompt: `[T3 Code: the user put off entering "${label}" until now. If you still need it, ask again with request_secret, the same way as before, and continue what was waiting on it. Reason you gave: ${item.reason}]`,
          enabled: true,
          schedule: { type: "once", runAt: until },
          projectId: thread.projectId,
          threadId: entry.threadId,
          threadMode: "continue",
          workspaceStrategy: { type: "root" },
          modelSelection: thread.modelSelection,
          runtimeMode: thread.runtimeMode,
          interactionMode: thread.interactionMode,
        },
      }),
    );
    if (scheduled !== null) return scheduled;
    const told = await message(
      entry,
      forkInboxReply(
        item.label,
        `Not now. T3 wakes you at ${until} to ask me again. Leave this until then, and do anything else that does not need it.`,
      ),
    );
    if (told !== null) return told;
    // The message can end the run that was waiting, which closes the card before this does.
    await declineSecret(entry.environmentId, item);
    return null;
  };

  const draftAction = async (
    entry: ForkInboxEntry,
    item: InboxDraftItem,
    action: ForkCommaDraftAction,
  ): Promise<string | null> => {
    const result = await actOnDraft({
      environmentId: entry.environmentId,
      input: {
        threadId: item.threadId,
        turnItemId: item.id,
        expected: { draftId: item.draftId, draftUpdatedAt: item.draftUpdatedAt },
        action,
      },
    });
    if (result._tag !== "Success")
      return isAtomCommandInterrupted(result)
        ? null
        : (commaDraftFailureMessage(squashAtomCommandFailure(result)) ??
            gt`Could not reach Comma. Try again.`);
    const name = item.recipientName;
    if (result.value.moved)
      return `${commaDraftMovedLine(result.value.moved, m)}. ${gt`Nothing was sent.`}`;
    if (result.value.outcome === "changed")
      return gt`The draft to ${{ name }} was edited in Comma. Check the new text and submit again.`;
    return result.value.outcome === "gone"
      ? gt`The draft to ${{ name }} is no longer in Comma.`
      : null;
  };

  const actions = {
    answer(entry: ForkInboxEntry, requestId: RuntimeRequestId, prepare: Prepare<PreparedAnswer>) {
      submit(entry, "answer", async () => {
        const prepared = await prepare();
        if ("error" in prepared) return prepared.error;
        const error = failure(
          await respond({
            environmentId: entry.environmentId,
            input: { threadId: entry.threadId, requestId, ...prepared },
          }),
        );
        if (error === null) settleSentAnswer(inboxThreadRef(entry), requestId);
        return error;
      });
    },

    /** Sends a message about an entry that is not a question. The draft or secret stays open. */
    reply(
      entry: InboxSubject,
      prepare: Prepare<{ readonly text: string; readonly attachments: readonly ChatAttachment[] }>,
      done: () => void,
    ) {
      submit(
        entry,
        "reply",
        async () => {
          const prepared = await prepare();
          if ("error" in prepared) return prepared.error;
          const error = await message(entry, prepared.text, prepared.attachments);
          if (error === null) done();
          return error;
        },
        true,
      );
    },

    dismiss(entry: ForkInboxEntry, item: InboxQuestionItem | InboxDraftItem | InboxSecretItem) {
      submit(entry, "dismiss", async () => {
        if (item.type === "secret_request") return declineSecret(entry.environmentId, item);
        if (item.type === "comma_draft") return draftAction(entry, item, { type: "discard" });
        const input = { threadId: item.threadId, requestId: item.requestId };
        return failure(
          item.responseMode === "message"
            ? await dismiss({
                environmentId: entry.environmentId,
                input: { ...input, forkRevision: item.questions[0]?.forkRevision },
              })
            : // A live picker blocks its run, so it needs an answer rather than a dismissal.
              await respond({
                environmentId: entry.environmentId,
                input: {
                  ...input,
                  answers: Object.fromEntries(
                    item.questions.map(({ id }) => [id, FORK_BOT_DISMISS_TEXT]),
                  ),
                },
              }),
        );
      });
    },

    sendDraft(entry: ForkInboxEntry, item: InboxDraftItem, action: ForkCommaDraftAction) {
      submit(entry, "send", () => draftAction(entry, item, action));
    },

    async snooze(
      entry: ForkInboxEntry,
      item: OrchestrationV2TurnItem | null,
      snoozedUntil: string | null,
    ) {
      const { environmentId, threadId } = entry;
      if (entry.reported && entry.itemId) {
        const input = { threadId, itemId: entry.itemId, snoozedUntil };
        await snoozeItem({ environmentId, input });
      } else if (item?.type === "comma_draft") {
        const error = await draftAction(entry, item, { type: "snooze", snoozedUntil });
        if (error) toastManager.add({ type: "error", title: error });
      } else if (item?.type === "secret_request") {
        if (!snoozedUntil) return;
        const error = await putOffSecret(entry, item, snoozedUntil);
        toastManager.add(
          error
            ? { type: "error", title: gt`Could not snooze it`, description: error }
            : { type: "success", title: gt`The bot will ask again then`, description: entry.title },
        );
      } else if (item?.type === "user_input_request") {
        const revision = item.questions[0]?.forkRevision;
        if (!revision) return;
        const input = { threadId, requestId: item.requestId, revision, snoozedUntil };
        await snoozeQuestion({ environmentId, input });
      }
      void refreshForkInbox(environmentId);
    },

    /** Opens a thread of the user's own on the request, which waits for them once it has read up. */
    async startThread(
      entry: ForkInboxEntry,
      item: InboxQuestionItem | InboxDraftItem | InboxSecretItem,
      brief: string,
    ) {
      const bot = readThreadShell(inboxThreadRef(entry));
      if (!bot) return false;
      const { environmentId } = entry;
      const { modelSelection, runtimeMode, interactionMode, projectId } = bot;
      const threadId: ThreadId = newThreadId();
      const report = (error: string) =>
        toastManager.add({
          type: "error",
          title: gt`Could not start a thread`,
          description: error,
        });
      const started = failure(
        await startTurn({
          environmentId,
          input: {
            threadId,
            message: { messageId: newMessageId(), role: "user", text: brief, attachments: [] },
            modelSelection,
            titleSeed: entry.title,
            runtimeMode,
            interactionMode,
            bootstrap: {
              createThread: {
                projectId,
                title: entry.title,
                modelSelection,
                runtimeMode,
                interactionMode,
                branch: null,
                worktreePath: null,
                createdAt: new Date().toISOString(),
              },
            },
          },
        }),
      );
      if (started !== null) {
        report(started);
        return false;
      }
      // Secrets stay in the list: only their own card can collect the credential.
      const handOffRequestId =
        item.type === "user_input_request"
          ? item.requestId
          : item.type === "comma_draft"
            ? (item.id as unknown as RuntimeRequestId)
            : null;
      const handed =
        handOffRequestId === null
          ? null
          : failure(
              await actOnInbox({
                environmentId,
                input: {
                  threadId: entry.threadId,
                  change: {
                    type: "hand_off",
                    requestId: handOffRequestId,
                    startedThreadId: threadId,
                  },
                },
              }),
            );
      if (handed !== null) report(handed);
      void refreshForkInbox(environmentId);
      toastManager.add({
        type: "success",
        title: gt`Thread started`,
        description: entry.title,
        actionProps: {
          children: gt`Open thread`,
          onClick: () =>
            void navigate({
              to: "/$environmentId/$threadId",
              params: buildThreadRouteParams({ environmentId, threadId }),
            }),
        },
      });
      return handed === null;
    },

    /** From the history: asks the question anew, and tells the bot to stop acting on the answer. */
    async takeBackAnswer(entry: InboxSubject, item: InboxQuestionItem) {
      const { environmentId, threadId } = entry;
      const error =
        failure(
          await actOnInbox({
            environmentId,
            input: { threadId, change: { type: "reopen", requestId: item.requestId } },
          }),
        ) ??
        (await message(
          entry,
          forkInboxReply(
            item.questions[0]?.question ?? entry.title,
            "I take back what I chose here. Stop acting on it and undo what you can. Tell me about anything you can't undo. The question is open again in my Inbox, so don't ask it a second time.",
          ),
        ));
      await refreshForkInbox(environmentId);
      toastManager.add(
        error === null
          ? { type: "success", title: gt`Back in your Inbox`, description: entry.title }
          : { type: "error", title: gt`Could not take it back`, description: error },
      );
    },

    async takeBack(entry: ForkInboxEntry) {
      await actOnInbox({
        environmentId: entry.environmentId,
        input: {
          threadId: entry.threadId,
          change: {
            type: "hand_off",
            requestId: entry.key as RuntimeRequestId,
            startedThreadId: null,
          },
        },
      });
      void refreshForkInbox(entry.environmentId);
    },

    acknowledge(updates: readonly ForkInboxUpdateEntry[], label: string, reply?: string) {
      const byThread = new Map<string, ForkInboxUpdateEntry[]>();
      for (const update of updates) {
        const key = `${update.environmentId}\n${update.threadId}`;
        byThread.set(key, [...(byThread.get(key) ?? []), update]);
      }
      inboxSubmissions.submit({
        kind: reply ? "reply" : "answer",
        label,
        closes: updates.map(inboxUpdateEntryId),
        dispatch: async () => {
          for (const batch of byThread.values()) {
            const [{ environmentId, threadId }] = batch as [ForkInboxUpdateEntry];
            const said = reply ? await message({ environmentId, threadId }, reply) : null;
            if (said !== null) return said;
            const change = {
              type: "acknowledge" as const,
              updateIds: batch.map(({ id }) => id),
            };
            const error = failure(await actOnInbox({ environmentId, input: { threadId, change } }));
            await refreshForkInbox(environmentId);
            // A reply that went out must not be offered again because the update stayed unread.
            if (error !== null && !reply) return error;
          }
          return null;
        },
      });
    },
    async snoozeEntry(entry: ForkInboxEntry, snoozedUntil: string | null) {
      const item = entry.reported ? null : ((await readForkInboxItem(entry))?.item ?? null);
      await actions.snooze(entry, item, snoozedUntil);
    },
    async dismissEntry(entry: ForkInboxEntry) {
      const item = (await readForkInboxItem(entry))?.item ?? null;
      if (
        item?.type !== "user_input_request" &&
        item?.type !== "comma_draft" &&
        item?.type !== "secret_request"
      ) {
        return false;
      }
      actions.dismiss(entry, item);
      return true;
    },
    async startThreadForEntry(entry: ForkInboxEntry, botName: string) {
      const item = (await readForkInboxItem(entry))?.item ?? null;
      if (
        item?.type !== "user_input_request" &&
        item?.type !== "comma_draft" &&
        item?.type !== "secret_request"
      ) {
        return false;
      }
      return actions.startThread(entry, item, forkInboxThreadBrief(entry.title, botName, item));
    },
    async wake(entry: ForkInboxEntry) {
      await actions.snoozeEntry(entry, null);
    },
    openThread(
      target: Pick<ForkInboxEntry, "environmentId" | "threadId"> & {
        readonly startedThreadId?: ThreadId | undefined;
      },
    ) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: buildThreadRouteParams({
          environmentId: target.environmentId,
          threadId: target.startedThreadId ?? target.threadId,
        }),
      });
    },
  };
  return actions;
}
export type InboxActions = ReturnType<typeof useInboxActions>;
