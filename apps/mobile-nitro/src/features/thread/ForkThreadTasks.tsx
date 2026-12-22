import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { msg } from "gt-i18n";
import { Text, View } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { Button } from "../../ui/Button.tsx";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import { ForkThreadTaskCards } from "../home/ForkWaitingCards.tsx";
import { useThreadContentInsets } from "./embedWidth.ts";

/** The tasks a bot reported, which have no place in its conversation. */
export function ForkThreadTasks({
  thread,
  onClose,
}: {
  readonly thread: EnvironmentThreadShell;
  readonly onClose: () => void;
}) {
  const m = useMessages();
  const theme = useTheme();
  const { top } = useSafeArea("top");
  const sides = useThreadContentInsets();
  return (
    <View
      layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, paddingTop: top }}
      style={{ background: theme.screen }}
    >
      <View
        layout={{
          flexDirection: "row",
          alignItems: "center",
          minHeight: 48,
          paddingLeft: sides.left + 16,
          paddingRight: sides.right + 4,
        }}
      >
        <Text fontSize={17} fontWeight="bold" color={theme.foreground} layout={{ flex: 1 }}>
          {m(msg("Tasks"))}
        </Text>
        <Button compact tone="text" label={m(msg("Back to chat"))} onPress={onClose} />
      </View>
      <ForkThreadTaskCards thread={thread} />
    </View>
  );
}
