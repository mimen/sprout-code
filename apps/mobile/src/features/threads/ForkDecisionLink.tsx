import type { ThreadFeedActivity } from "@t3tools/client-runtime/work-log/thread-feed";
import { MessageId, type EnvironmentId } from "@t3tools/contracts";
import { formatMessageTimestamp } from "@t3tools/shared/messageTimestamp";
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
