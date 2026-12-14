import { forkBackgroundActions } from "@t3tools/client-runtime/state/fork-bots";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import * as Dialog from "../../components/ui/Dialog";
import { appAtomRegistry } from "../../state/atom-registry";
import { forkInbox, refreshForkWaiting } from "../../state/fork-inbox";
import { readEnvironmentScope, useEnvironmentsWithScope } from "../../state/session";
import { threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useForkWaiting } from "../threads/ForkThreadTasks";
import { useThreadListNow } from "../threads/use-thread-list-now";

export const keyOf = (t: EnvironmentThreadShell) => JSON.stringify([t.environmentId, t.id]);
const scopeOf = (entry: { readonly environmentId: string; readonly threadId: string }) =>
  JSON.stringify([entry.environmentId, entry.threadId]);

// A full thread subscription belongs only to the active request. The rest of the
// pager and the snoozed menu can use the scoped index, even across environments.
export function useForkGlobalQueue(filtered: readonly EnvironmentThreadShell[]) {
  const gt = useGT();
  const { questions, drafts, secretThreads, tasks, snoozed } = useForkWaiting();
  const now = Date.parse(
    useThreadListNow(
      questions.map((q) => ({ snoozedUntil: q.questions[0]?.forkSnoozedUntil ?? null })),
    ),
  );
  const allowed = useEnvironmentsWithScope(filtered, AuthOrchestrationOperateScope);
  const changeQuestion = useAtomCommand(threadEnvironment.snoozeUserInput);
  const changeTask = useAtomCommand(threadEnvironment.snoozeBotItem);
  const scopes = new Map(filtered.map((t) => [keyOf(t), t]));
  const counts = new Map<string, number>();
  const sleepers = new Set<string>();
  const wakeActions = [];
  for (const entry of [
    ...tasks,
    ...drafts,
    ...secretThreads,
    ...filtered.flatMap(forkBackgroundActions),
  ]) {
    const scope = scopeOf(entry);
    counts.set(scope, (counts.get(scope) ?? 0) + 1);
  }
  for (const entry of [...questions, ...snoozed]) {
    const scope = scopeOf(entry);
    const thread = scopes.get(scope);
    if (!thread) continue;
    const { environmentId, id: threadId } = thread;
    const question = "questions" in entry ? entry.questions[0] : null;
    const sleeping = question?.forkSnoozedUntil && Date.parse(question.forkSnoozedUntil) > now;
    const task = "item" in entry ? entry.item : null;
    if (!sleeping && !task) {
      counts.set(scope, (counts.get(scope) ?? 0) + 1);
      continue;
    }
    sleepers.add(scope);
    const revision = question?.forkRevision;
    const requestId = "requestId" in entry ? entry.requestId : null;
    const wake = async () => {
      if (!readEnvironmentScope(environmentId, AuthOrchestrationOperateScope)) return;
      const result = task
        ? await changeTask({
            environmentId,
            input: { threadId, itemId: task.id, snoozedUntil: null },
          })
        : requestId && revision
          ? await changeQuestion({
              environmentId,
              input: { threadId, requestId, revision, snoozedUntil: null },
            })
          : null;
      if (result?._tag !== "Success") Dialog.alert(gt`An error occurred.`, gt`Try again.`);
      else if (task) appAtomRegistry.refresh(forkInbox.queue({ environmentId, input: {} }));
      else refreshForkWaiting(environmentId);
    };
    wakeActions.push({
      scope,
      id: JSON.stringify([scope, requestId, task?.id]),
      title: question?.question ?? task?.summary ?? "",
      disabled: !allowed.has(environmentId),
      wake: () => void wake(),
    });
  }
  const active = filtered.filter((t) => counts.has(keyOf(t)) || !sleepers.has(keyOf(t)));
  return { threads: active.length ? active : filtered.slice(0, 1), counts, wakeActions, drafts };
}
