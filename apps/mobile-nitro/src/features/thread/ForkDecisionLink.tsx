import type { ThreadFeedActivity } from "@t3tools/client-runtime/work-log/thread-feed";
import { formatMessageTimestamp } from "@t3tools/shared/messageTimestamp";
import { msg } from "gt-i18n";
import { Pressable } from "../../ui/Pressable.tsx";
import { Text } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { Icon } from "../../ui/Icon.tsx";
import { useTheme } from "../../ui/theme.ts";

export function ForkDecisionLink({
  link,
  jump,
}: {
  link: NonNullable<ThreadFeedActivity["forkLink"]>;
  jump: (id: string) => void;
}) {
  const m = useMessages();
  const theme = useTheme();
  return (
    <Pressable
      onPress={() => jump(link.target)}
      layout={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingTop: 6,
        paddingBottom: 6,
        paddingLeft: 4,
      }}
    >
      <Icon name={link.delivery ? "arrow.up" : "arrow.down"} size={13} color={theme.iconSubtle} />
      <Text color={theme.muted} fontSize={14} numberOfLines={1} layout={{ flexShrink: 1 }}>
        {link.delivery ? link.topic : m(msg("Answered"))}
      </Text>
      <Text color={theme.muted} fontSize={12}>
        {formatMessageTimestamp(link.answeredAt)}
      </Text>
    </Pressable>
  );
}
