import {
  buildPendingUserInputAnswers,
  setPendingUserInputCustomAnswer,
  togglePendingUserInputOptionSelection,
} from "@t3tools/client-runtime/state/pending-user-input";
import { forkTaskAnswer } from "@t3tools/client-runtime/state/fork-bots";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import {
  seedUserInputDraftAnswers,
  userInputDraftKey,
} from "@t3tools/client-runtime/state/thread-requests";
import {
  AuthOrchestrationOperateScope,
  type ForkInboxItemResult,
  type OrchestrationV2UserInputQuestion,
} from "@t3tools/contracts";
import { useGT } from "gt-react";

import { usePendingUserInputAnswers } from "../../questionAttachments";
import type { PendingUserInput } from "../../session-logic";
import { inboxThreadRef } from "../../state/forkInbox";
import { useEnvironment } from "../../state/environments";
import { useEnvironmentScope } from "../../state/session";
import { useForkAnswerFiles } from "../chat/forkAnswerFiles";
import { useInboxOutcomes } from "./inboxSession";
import type { InboxActions } from "./useInboxActions";
import { useThreadCwd } from "./useThreadCwd";

const NO_DRAFTS = {};

/**
 * What answers an open question, wherever its card is: on its own page, in a report, and in the
 * reply box of either. The draft lives in the app's stores, so all of them hold the same one.
 */
export function useInboxQuestion(input: {
  entry: ForkInboxEntry;
  item: ForkInboxQuestionItem;
  detail: ForkInboxItemResult;
  actions: InboxActions;
  /** It left the list by the user's hand. */
  onClosed: (entry: ForkInboxEntry) => void;
}) {
  const { entry, item, detail, actions, onClosed } = input;
  const gt = useGT();
  const threadRef = inboxThreadRef(entry);
  const { environmentId, threadId } = threadRef;
  const single = item.questions.length === 1 ? item.questions[0]! : null;
  const facts = single?.forkFacts;
  const { requestId } = item;

  const draftKey = userInputDraftKey(environmentId, threadId, requestId);
  const stored = usePendingUserInputAnswers((state) => state[draftKey] ?? NO_DRAFTS);
  const drafts = seedUserInputDraftAnswers(item.questions, stored);
  const files = useForkAnswerFiles(
    threadRef,
    requestId,
    item.questions.map(({ id }) => id),
  );
  const outcome = useInboxOutcomes((state) => state[draftKey] ?? "");
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const supportsAttachments = (useEnvironment(environmentId)?.serverConfig ?? null) !== null;
  const cwd = useThreadCwd(threadRef);
  const request: PendingUserInput = {
    requestId,
    createdAt: entry.createdAt,
    questions: item.questions.map((question) => ({
      ...question,
      multiSelect: question.multiSelect ?? false,
    })),
    ...(item.responseMode ? { responseMode: item.responseMode } : {}),
    responseCapability: detail.responseCapability ?? "message",
    // Dismissing sits with the page's own actions.
    dismissible: false,
  };
  const answerable = canOperate && request.responseCapability !== "not_resumable";

  const setDraft = (
    id: string,
    next: Parameters<typeof togglePendingUserInputOptionSelection>[1],
  ) =>
    usePendingUserInputAnswers.setState((state) => ({
      [draftKey]: { ...state[draftKey], [id]: next ?? {} },
    }));
  const select = (question: OrchestrationV2UserInputQuestion, value: string) => {
    setDraft(
      question.id,
      togglePendingUserInputOptionSelection(question, drafts[question.id], value),
    );
    return true;
  };
  const type = (question: OrchestrationV2UserInputQuestion, value: string) =>
    setDraft(question.id, setPendingUserInputCustomAnswer(question, drafts[question.id], value));

  const answers = buildPendingUserInputAnswers(
    item.questions,
    Object.fromEntries(
      item.questions.map(({ id }) => [
        id,
        { ...drafts[id], attachmentCount: files.counts[id] ?? 0 },
      ]),
    ),
  );
  const ready = answerable && answers !== null && !files.blocked;
  const send = (values: NonNullable<typeof answers>) => {
    actions.answer(entry, requestId, () => files.prepare(draftKey, stored, values), values);
    onClosed(entry);
  };
  const typed = single ? (drafts[single.id]?.customAnswer?.trim() ?? "") : "";
  const typedFiles = single ? (files.counts[single.id] ?? 0) : 0;
  /** A task takes its outcome with whatever closes it. */
  const finish = (done: boolean) => {
    if (!single || !answerable || files.blocked) return;
    const words = [outcome.trim(), typed].filter(Boolean).join("\n\n");
    send({
      [single.id]: forkTaskAnswer(words || (done ? "" : gt`Handing this back to you.`), done),
    });
  };
  return {
    threadRef,
    cwd,
    single,
    facts,
    request,
    draftKey,
    drafts,
    files,
    outcome,
    typed,
    typedFiles,
    supportsAttachments,
    answerable,
    answers,
    ready,
    select,
    type,
    send,
    finish,
  };
}
