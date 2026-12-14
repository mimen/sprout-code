import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope, type ScopedThreadRef } from "@t3tools/contracts";
import { appAtomRegistry } from "../../state/registry.ts";
import { readEnvironmentScope } from "../../state/server.ts";
import { useThreadListNow } from "../../state/threadList.ts";
import { msg } from "gt-i18n";
import { View } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { useTheme } from "../../ui/theme.ts";
import { chooseCustomSnooze } from "../home/threadListActions.ts";
import { dismissUserInput, whileResponding } from "../../state/threadRequests.ts";
import { environmentThreadDetails, threadEnvironment } from "../../state/threads.ts";

export function useSleepingQuestions(choices: readonly ThreadPendingUserInput[]) {
  const times = choices.map(({ questions }) => ({
    snoozedUntil: questions[0]?.forkSnoozedUntil ?? null,
  }));
  const now = Date.parse(useThreadListNow(times));
  const sleeping = new Set<string>();
  for (const request of choices) {
    const q = request.questions[0];
    if (q?.forkRevision !== undefined && q.forkSnoozedUntil && Date.parse(q.forkSnoozedUntil) > now)
      sleeping.add(request.requestId);
  }
  return sleeping;
}

export function setQuestionSnooze(
  ref: ScopedThreadRef,
  request: ThreadPendingUserInput,
  snoozedUntil: string | null,
) {
  const original = request.questions[0];
  const revision = original?.forkRevision;
  if (
    revision === undefined ||
    !readEnvironmentScope(ref.environmentId, AuthOrchestrationOperateScope)
  )
    return;
  // The native date chooser can remain open across edits or an answer on another device.
  const latest = appAtomRegistry
    .get(environmentThreadDetails.pendingRequestsAtom(ref))
    ?.userInputs.find((r) => r.requestId === request.requestId)?.questions[0];
  if (latest?.forkRevision !== revision || latest.forkSnoozedUntil !== original?.forkSnoozedUntil)
    return;
  return whileResponding(request.requestId, () =>
    runAtomCommand(appAtomRegistry, threadEnvironment.snoozeUserInput, {
      environmentId: ref.environmentId,
      input: { threadId: ref.threadId, requestId: request.requestId, revision, snoozedUntil },
    }),
  );
}

export function ForkRequestActions({
  threadRef,
  request,
  disabled,
  task,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly request: ThreadPendingUserInput;
  readonly disabled: boolean;
  readonly task:
    | { readonly dismiss: () => void; readonly snooze?: (until: string) => void }
    | undefined;
}) {
  const theme = useTheme();
  const m = useMessages();
  const later = async () => {
    const until = await chooseCustomSnooze();
    if (!until) return;
    if (task) task.snooze?.(until);
    else await setQuestionSnooze(threadRef, request, until);
  };
  const action = (name: "clock" | "slash.circle", title: string, onPress: () => void) => (
    <View layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <Icon name={name} size={16} color={disabled ? theme.tertiary : theme.iconMuted} />
      {!disabled && (
        <MenuOverlay items={[]} accessibilityTitle={title} onSelect={() => {}} onPress={onPress} />
      )}
    </View>
  );
  return (
    <>
      {(request.questions[0]?.forkRevision !== undefined || task?.snooze) &&
        action("clock", m(msg({ context: "verb, confirm button" })`Snooze`), () => void later())}
      {request.dismissible &&
        action("slash.circle", m(msg("Dismiss without answering")), () =>
          task ? task.dismiss() : void dismissUserInput(threadRef, request),
        )}
    </>
  );
}
