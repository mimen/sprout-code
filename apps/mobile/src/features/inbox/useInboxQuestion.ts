import { useAtomValue } from "@effect/atom-react";
import { forkTaskAnswer } from "@t3tools/client-runtime/state/fork-bots";
import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkInboxQuestionItem } from "@t3tools/client-runtime/state/fork-inbox-text";
import {
  AuthOrchestrationOperateScope,
  type ForkInboxItemResult,
  type ProviderUserInputAnswers,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { useGT } from "gt-react-native";

import { useProject, useThreadShell } from "../../state/entities";
import { inboxActions } from "../../state/fork-inbox-list";
import { useEnvironmentScope } from "../../state/session";
import { inboxOutcomesAtom, useInboxAnswer } from "./useInboxAnswer";

export function useWorkspaceRoot(ref: ScopedThreadRef) {
  const thread = useThreadShell(ref);
  const project = useProject(
    thread ? { environmentId: ref.environmentId, projectId: thread.projectId } : null,
  );
  return { thread, workspaceRoot: thread?.worktreePath ?? project?.workspaceRoot ?? null };
}

/**
 * What answers an open question, wherever its card is: on its own page, in a report, and in the
 * reply box of either. The draft lives in the app's stores, so all of them hold the same one.
 */
export function useInboxQuestion(input: {
  readonly entry: ForkInboxEntry;
  readonly item: ForkInboxQuestionItem;
  readonly detail: ForkInboxItemResult;
  /** False while the list already has another version of it. */
  readonly current?: boolean;
  /** It left the list by the user's hand. */
  readonly onClosed: () => void;
}) {
  const { entry, item, detail, onClosed } = input;
  const { environmentId, threadId } = entry;
  const gt = useGT();
  const threadRef = { environmentId, threadId };
  const { thread, workspaceRoot } = useWorkspaceRoot(threadRef);
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const answer = useInboxAnswer({
    item,
    detail,
    threadRef,
    thread,
    createdAt: entry.createdAt,
    canOperate: canOperate && input.current !== false,
  });
  const { single, answers, answerable, blocked, typed, outcomeKey } = answer;
  const outcome = useAtomValue(inboxOutcomesAtom, (outcomes) => outcomes[outcomeKey] ?? "");
  const send = (values: ProviderUserInputAnswers) => {
    const prepared = answer.prepare(values);
    if (!prepared) return;
    inboxActions.answer(entry, item.requestId, prepared);
    onClosed();
  };
  return {
    ...answer,
    place: { environmentId, threadId, workspaceRoot },
    thread,
    outcome,
    stopped: answer.request.responseCapability === "not_resumable",
    ready: answerable && answers !== null && !blocked,
    /** Sends what is picked and typed. */
    submit: () => {
      if (answers) send(answers);
    },
    /** A task takes its outcome with whatever closes it. */
    finish(done: boolean) {
      if (!single || !answerable || blocked) return;
      const words = [outcome.trim(), typed].filter(Boolean).join("\n\n");
      send({
        [single.id]: forkTaskAnswer(words || (done ? "" : gt`Handing this back to you.`), done),
      });
    },
  };
}
export type InboxQuestion = ReturnType<typeof useInboxQuestion>;
