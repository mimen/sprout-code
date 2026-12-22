import {
  forkBotItemAnswer,
  forkBotItemDismiss,
  forkBotItemKey,
  forkTaskAnswer,
  forkInboxTasks,
} from "@t3tools/client-runtime/state/fork-bots";
import {
  buildPendingUserInputAnswers,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  onThreadRequestsResolved,
  questionAnswerModel,
  resolvedQuestionDraftKeys,
  type ThreadPendingUserInput,
} from "@t3tools/client-runtime/state/thread-requests";
import type { ScopedThreadRef, ServerConfig } from "@t3tools/contracts";
import { msg } from "gt-i18n";
import { m } from "../i18n/messages.ts";
import {
  clearDraftAttachments,
  forkAttachmentDraftsAtom,
  readDraftAttachments,
  uploadAttachmentsForSend,
} from "./composerAttachments.ts";
import { answerDraftKey, answerDraftPrefix } from "./forkAnswerKey.ts";
import { forkInbox, sendInboxMessage } from "./forkInbox.ts";
import { questionReplies } from "./forkQuestionReplies.ts";
import { appAtomRegistry } from "./registry.ts";
import { serverEnvironment } from "./server.ts";
import { currentInput, userInputDraftsAtom, whileResponding } from "./threadRequests.ts";
import {
  composerSettingsAtom,
  environmentThreadDetails,
  reconcileAnswerModel,
  threadEnvironment,
} from "./threads.ts";

export type ReportedTask = {
  readonly entry: ReturnType<typeof forkInboxTasks>[number];
  readonly snooze: (until: string) => void;
};

export function supportsAnswerFiles(
  capabilities: ServerConfig["environment"]["capabilities"] | undefined,
  request: ThreadPendingUserInput,
  task: ReportedTask | undefined,
) {
  return (
    !!capabilities?.attachmentUploads &&
    (!!task || (request.responseMode === "message" && !!capabilities.questionAttachments))
  );
}

onThreadRequestsResolved((event) => {
  for (const key of resolvedQuestionDraftKeys(
    Object.keys(appAtomRegistry.get(forkAttachmentDraftsAtom)),
    answerDraftPrefix(event),
    questionReplies.keepUnsent(event).pendingRequestIds,
  )) {
    clearDraftAttachments(key, event.environmentId);
  }
});

export function answerFiles(
  ref: ScopedThreadRef,
  request: ThreadPendingUserInput,
  task: ReportedTask | undefined,
) {
  const { environmentId, threadId } = ref;
  const question = request.questions[0]!;
  const draftKey = answerDraftKey(ref, request);
  const keyFor = (questionId: string) =>
    (task ? "reported:" : "") +
    answerDraftPrefix(ref) +
    encodeURIComponent(JSON.stringify([request.requestId, questionId]));
  const key = keyFor(question.id);
  const current = () =>
    currentInput(ref, request) &&
    (task
      ? forkInboxTasks(appAtomRegistry.get(forkInbox.inboxAtom), Date.now()).some(
          (entry) => forkBotItemKey(entry) === forkBotItemKey(task.entry),
        )
      : appAtomRegistry
          .get(environmentThreadDetails.pendingRequestsAtom(ref))
          ?.userInputs.some(
            (row) =>
              row.requestId === request.requestId &&
              row.questions.length === 1 &&
              row.questions[0]?.id === question.id,
          ));

  return {
    key,
    keyFor,
    pick: (run: () => Promise<void>) =>
      whileResponding(request.requestId, async () => {
        if (!current()) return;
        await run();
        // A picker can outlive a resolution on another device. Preserve earlier revisions.
        const pending = appAtomRegistry.get(environmentThreadDetails.pendingRequestsAtom(ref));
        if (
          !task &&
          pending &&
          !pending.userInputs.some((row) => row.requestId === request.requestId)
        ) {
          clearDraftAttachments(key, environmentId);
        }
      }),
    send: (
      draft: PendingUserInputDraftAnswer | undefined,
      files: ReturnType<typeof readDraftAttachments>,
      action: "reply" | "done" | "dismiss",
    ) =>
      whileResponding(request.requestId, async () => {
        const failure = m(msg("Could not send the answer"));
        const stored = appAtomRegistry.get(userInputDraftsAtom)[draftKey];
        const unchanged = () =>
          current() &&
          readDraftAttachments(key) === files &&
          appAtomRegistry.get(userInputDraftsAtom)[draftKey] === stored;
        if (!unchanged() || (stored?.[question.id] && stored[question.id] !== draft))
          return failure;
        const answers = inboxAnswers(question, draft, files.length, action === "done");
        if (action !== "dismiss" && !answers) return failure;
        const sending = action === "dismiss" ? [] : files;
        const supported = () =>
          !sending.length ||
          supportsAnswerFiles(
            appAtomRegistry.get(serverEnvironment.configValueAtom(environmentId))?.environment
              .capabilities,
            request,
            task,
          );
        if (!supported()) return m(msg("This server does not support file attachments."));
        const uploaded = await uploadAttachmentsForSend(environmentId, sending);
        if (uploaded._tag === "Failed") return uploaded.message;
        if (!unchanged() || !supported() || uploaded.references.length !== sending.length)
          return failure;
        const { references } = uploaded;
        if (task) {
          let text;
          if (action === "dismiss") {
            text = forkBotItemDismiss(question.id);
          } else {
            const answer = answers?.[question.id];
            if (answer === undefined) return failure;
            text = forkBotItemAnswer(question.id, answer);
          }
          if (!(await sendInboxMessage(ref, text, task.entry, references))) return failure;
          const drafts = appAtomRegistry.get(userInputDraftsAtom);
          if (stored && drafts[draftKey] === stored) {
            const { [draftKey]: _sent, ...rest } = drafts;
            appAtomRegistry.set(userInputDraftsAtom, rest);
          }
        } else {
          if (!answers || action === "dismiss") return failure;
          const thread = appAtomRegistry.get(environmentThreadDetails.threadAtom(ref));
          const selection = questionAnswerModel(
            request,
            thread?.projection.thread.modelSelection,
            appAtomRegistry.get(composerSettingsAtom(ref)).modelSelection,
          );
          const result = await runAtomCommand(
            appAtomRegistry,
            threadEnvironment.respondToUserInput,
            {
              environmentId,
              input: {
                threadId,
                requestId: request.requestId,
                answers,
                ...selection,
                ...(references.length
                  ? { attachmentsByQuestionId: { [question.id]: references } }
                  : {}),
              },
            },
          );
          if (result._tag !== "Success") return failure;
          if (selection.modelSelection)
            reconcileAnswerModel(ref, selection.modelSelection, result.value.sequence);
        }
        if (files.length && readDraftAttachments(key) === files)
          clearDraftAttachments(key, environmentId);
        return null;
      }),
  };
}

export function inboxAnswers(
  question: ThreadPendingUserInput["questions"][number],
  draft: PendingUserInputDraftAnswer | undefined,
  attachmentCount: number,
  done: boolean,
) {
  return buildPendingUserInputAnswers([question], {
    [question.id]: {
      ...draft,
      attachmentCount,
      ...(done ? { customAnswer: forkTaskAnswer(draft?.customAnswer ?? "", true) } : {}),
    },
  });
}
