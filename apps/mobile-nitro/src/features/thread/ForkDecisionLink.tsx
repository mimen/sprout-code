import {
  forkInboxAuthor,
  type ThreadFeedActivity,
} from "@t3tools/client-runtime/work-log/thread-feed";
import { formatMessageTimestamp } from "@t3tools/shared/messageTimestamp";
import { msg } from "gt-i18n";
import { Pressable } from "../../ui/Pressable.tsx";
import { Text, View } from "nitro-ui-renderer";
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

export function ForkWorkLink({
  row,
  jump,
}: {
  row: ThreadFeedActivity;
  jump: (id: string) => void;
}) {
  const theme = useTheme();
  const { item, visibility, sourceThreadId } = row.projectedItem;
  if (
    item.type !== "user_input_request" ||
    item.questionAnswer?.requestId !== item.requestId ||
    !item.forkWork
  )
    return null;
  const work = item.forkWork;
  const attribution = [forkInboxAuthor(work), formatMessageTimestamp(work.at)].join(" · ");
  const content = (
    <View layout={{ flexShrink: 1, gap: 4 }}>
      <Text fontSize={12} color={theme.muted}>
        {attribution}
      </Text>
      <Text fontSize={14} color={theme.foreground}>
        {work.summary}
      </Text>
    </View>
  );
  if (visibility !== "local" || item.threadId !== sourceThreadId) return content;
  return (
    <Pressable
      onPress={() => jump(work.itemId)}
      layout={{ flexDirection: "row", alignItems: "center", gap: 6, padding: 4 }}
    >
      <Icon name="arrow.down" size={13} color={theme.iconSubtle} />
      {content}
    </Pressable>
  );
}
