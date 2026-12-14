import type { ComponentProps } from "react";
import { ScrollView, View } from "react-native";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { SecretRequestCard } from "./SecretRequestCard";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import type { ForkInboxBarProps } from "./ForkInboxBar";
import { InboxContext } from "./ForkTimelineRequest";
import { ThreadFeed } from "./ThreadFeed";
import { ForkRequestReader } from "./ForkRequestReader";

export function ForkThreadFeed({
  inboxBar,
  readerTop,
  keyboardHeight,
  ...feed
}: ComponentProps<typeof ThreadFeed> & {
  readonly inboxBar: ForkInboxBarProps | undefined;
  readonly readerTop: number;
  readonly keyboardHeight: number;
}) {
  const request = inboxBar?.choices.find((r) => r.requestId === inboxBar.selected);
  const iconColor = useControlTheme().colors["--color-icon-subtle"];
  const { contentInsetEndAdjustment, keyboardOffset, contentSideInsets } = feed;
  const readerStyle = useAnimatedStyle(() => ({
    bottom: contentInsetEndAdjustment.value + Math.max(0, keyboardHeight - keyboardOffset),
  }));
  return (
    <InboxContext value={inboxBar}>
      <View
        className="flex-1"
        style={request ? { opacity: 0 } : undefined}
        pointerEvents={request ? "none" : "auto"}
        accessibilityElementsHidden={!!request}
        importantForAccessibility={request ? "no-hide-descendants" : "auto"}
      >
        <ThreadFeed {...feed} />
      </View>
      {request && (
        <Animated.View
          className="absolute"
          style={[
            {
              top: readerTop,
              left: contentSideInsets?.left ?? 0,
              right: contentSideInsets?.right ?? 0,
            },
            readerStyle,
          ]}
        >
          {inboxBar?.secret ? (
            <ScrollView
              key={JSON.stringify([feed.environmentId, feed.threadId, inboxBar.secret.item.id])}
              className="min-h-0 flex-1"
              keyboardDismissMode="on-drag"
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="grow items-center justify-end"
            >
              <View className="w-full px-4 py-2" style={{ maxWidth: feed.contentMaxWidth }}>
                <SecretRequestCard
                  environmentId={feed.environmentId}
                  threadId={feed.threadId}
                  projectedItem={inboxBar.secret}
                  iconColor={iconColor}
                />
              </View>
            </ScrollView>
          ) : (
            <ForkRequestReader
              environmentId={feed.environmentId}
              threadId={feed.threadId}
              pendingUserInput={request}
              workspaceRoot={feed.workspaceRoot ?? null}
              maxWidth={feed.contentMaxWidth}
            />
          )}
        </Animated.View>
      )}
    </InboxContext>
  );
}
