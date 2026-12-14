import {
  forkInboxAuthor,
  type ThreadFeedActivity,
} from "@t3tools/client-runtime/work-log/thread-feed";
import { MessageId, type EnvironmentId } from "@t3tools/contracts";
import { formatMessageTimestamp } from "@t3tools/shared/messageTimestamp";
import { View } from "react-native";
import { useGT } from "gt-react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";
import { scopedThreadKey } from "../../lib/scopedEntities";
import { requestThreadMessageJump } from "./threadMessageJump";
import { WorkLogIconSlot, WorkLogPressable } from "./work-log-layout";

export function ForkDecisionLink({
  row,
  environmentId,
}: {
  row: ThreadFeedActivity;
  environmentId: EnvironmentId;
}) {
  const gt = useGT();
  const link = row.forkLink;
  if (!link) return null;
  const key = scopedThreadKey(environmentId, row.projectedItem.sourceThreadId);
  return (
    <WorkLogPressable
      accessibilityRole="link"
      onPress={() => requestThreadMessageJump(key, MessageId.make(link.target))}
    >
      <WorkLogIconSlot>
        <SymbolView
          name={link.delivery ? "arrow.up" : "arrow.down"}
          size={13}
          type="monochrome"
          tintColorClassName="accent-foreground-muted"
        />
      </WorkLogIconSlot>
      <Text numberOfLines={1} className="shrink text-sm text-foreground-muted">
        {link.delivery ? link.topic : gt`Answered`}
      </Text>
      <Text className="text-xs text-foreground-muted">
        {formatMessageTimestamp(link.answeredAt)}
      </Text>
    </WorkLogPressable>
  );
}

export function ForkWorkLink({
  row,
  environmentId,
}: {
  row: ThreadFeedActivity;
  environmentId: EnvironmentId;
}) {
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
    <View className="shrink gap-1 py-1">
      <Text className="text-xs text-foreground-muted">{attribution}</Text>
      <Text className="text-sm text-foreground">{work.summary}</Text>
    </View>
  );
  if (visibility !== "local" || item.threadId !== sourceThreadId) return content;
  const key = scopedThreadKey(environmentId, sourceThreadId);
  return (
    <WorkLogPressable
      accessibilityRole="link"
      onPress={() => requestThreadMessageJump(key, MessageId.make(work.itemId))}
    >
      <WorkLogIconSlot>
        <SymbolView
          name="arrow.down"
          size={13}
          type="monochrome"
          tintColorClassName="accent-foreground-muted"
        />
      </WorkLogIconSlot>
      {content}
    </WorkLogPressable>
  );
}
