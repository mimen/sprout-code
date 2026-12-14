import { StackActions, useNavigation } from "@react-navigation/native";
import { msg, useMessages } from "gt-react-native";
import { View } from "react-native";
import { AppText } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { useDeadlinePassed } from "../../lib/clock";
import { uuidv4 as uuid } from "../../lib/uuid";
import { appAtomRegistry } from "../../state/atom-registry";
import { environmentPresentations } from "../../state/presentation";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/session";
import { terminalEnvironment } from "../../state/terminal";
import { environmentThreadDetails } from "../../state/threads";
import { useKnownTerminalSessions } from "../../state/use-terminal-session";
import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { usePreparedAction, type ActionProps } from "../../state/forkPreparedAction";

import type { ThreadUserInputQuestion } from "@t3tools/client-runtime/state/thread-requests";

export function ForkPreparedAction({
  question,
  ...target
}: Pick<ActionProps, "threadRef" | "requestId"> & { question: ThreadUserInputQuestion }) {
  const { forkPreparedAction: action, forkRevision: revision } = question;
  if (
    !action ||
    !revision ||
    !question.forkManualAuth ||
    !question.forkTask ||
    !target.requestId.startsWith("fork:inbox:")
  )
    return null;
  return <ActionCard {...target} action={action} revision={revision} />;
}

function ActionCard(props: ActionProps) {
  const { threadRef, requestId, action } = props;
  const { environmentId, threadId } = threadRef;
  const m = useMessages();
  const navigation = useNavigation();
  const host = useAtomValue(environmentPresentations.presentationsAtom).get(environmentId);
  const machine = host?.serverConfig?.environment;
  const { sessions } = useKnownTerminalSessions(threadRef);
  const expired = useDeadlinePassed(action.expiresAt ? Date.parse(action.expiresAt) : null);
  const canAnswer = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const launch = usePreparedAction(props, {
    registry: appAtomRegistry,
    terminal: terminalEnvironment,
    sessions,
    readScope: readEnvironmentScope,
    uuid,
    expired,
    canAnswer,
    supported:
      host?.connection.phase === "connected" &&
      machine?.environmentId === environmentId &&
      (machine.platform.os === "linux" || machine.platform.os === "darwin"),
    current: () =>
      appAtomRegistry
        .get(environmentThreadDetails.pendingRequestsAtom(threadRef))
        ?.userInputs.find((r) => r.requestId === requestId)?.questions[0],
    show: (terminalId) =>
      navigation.dispatch(
        StackActions.push("ThreadTerminal", { environmentId, threadId, terminalId }),
      ),
  });
  const literal = (value: string) => (
    <AppText selectable className="font-mono text-sm leading-5">
      {value}
    </AppText>
  );
  const caption = (value: string) => (
    <AppText textRole="footnote" className="text-foreground-secondary">
      {value}
    </AppText>
  );
  return (
    <View className="gap-1.5">
      {caption(machine?.label ?? host?.entry.target.label ?? environmentId)}
      {caption(m(msg("Working directory")))}
      {literal(action.cwd)}
      {caption(m(msg("Command")))}
      {literal(action.command)}
      {action.verify && caption(m(msg("Verify")))}
      {action.verify && literal(action.verify)}
      {action.expiresAt && caption(action.expiresAt)}
      {expired && caption(m(msg("Expired. Ask for a new request.")))}
      {!launch.available &&
        !expired &&
        caption(m(msg("Ask the host owner for terminal access or a manual sign-in option.")))}
      {launch.failed &&
        caption(m(msg("Check the terminal and refresh the request before retrying.")))}
      <Button
        label={
          launch.busy
            ? m(msg("Opening…"))
            : launch.existing
              ? m(msg("Open terminal"))
              : launch.failed
                ? m(msg("Retry"))
                : m(msg("Run"))
        }
        disabled={launch.disabled}
        onPress={() => void launch.press()}
      />
    </View>
  );
}
