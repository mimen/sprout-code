import { type StackNavigationProp, useNavigation } from "nitro-ui-navigation";
import type { DetailRoutes } from "../../routes.ts";
import { msg } from "gt-i18n";
import { Text, View } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { randomUUID as uuid } from "../../platform/native.ts";
import { environmentPresentations } from "../../state/environments.ts";
import { appAtomRegistry } from "../../state/registry.ts";
import { readEnvironmentScope, useEnvironmentScope } from "../../state/server.ts";
import { terminalEnvironment, useKnownTerminalSessions } from "../../state/terminal.ts";
import { useDeadlinePassed } from "../../state/threadList.ts";
import { environmentThreadDetails } from "../../state/threads.ts";
import { Button } from "../../ui/Button.tsx";
import { useTheme } from "../../ui/theme.ts";
import monoFont from "../../assets/fonts/MesloLGS-NF-Regular.ttf";
import { useAtomValue } from "@effect/atom-react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import {
  usePreparedAction,
  type ActionProps,
} from "../../../../mobile/src/state/forkPreparedAction.ts";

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
  const theme = useTheme();
  const navigation = useNavigation<StackNavigationProp<DetailRoutes>>();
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
      navigation.push("ThreadTerminal", { environmentId, threadId, terminalId }),
  });
  const literal = (value: string) => (
    <Text font={monoFont} fontSize={13} lineHeight={19} color={theme.foreground}>
      {value}
    </Text>
  );
  const caption = (value: string) => (
    <Text fontSize={14} color={theme.secondary}>
      {value}
    </Text>
  );
  return (
    <View layout={{ gap: 6 }}>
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
