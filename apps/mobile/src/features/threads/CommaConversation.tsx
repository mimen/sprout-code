// fork: comma-drafts
import { msg, useMessages } from "gt-react-native";
import { useState } from "react";
import { useIsFocused } from "@react-navigation/native";
import { useKeyboardState } from "react-native-keyboard-controller";
import { useAppActive } from "../../lib/appState";
import { usePaneRole } from "../../components/ui/Pane";
import { Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import { AppText as Text } from "../../components/ui/AppText";
import { appAtomRegistry } from "../../state/atom-registry";
import { serverEnvironment } from "../../state/server";
import { useCommaConversation, type ConversationProps } from "./useCommaConversation";
import { useMessageTimeFormatter } from "./useMessageTimeFormatter";

export function CommaConversation(props: ConversationProps) {
  const m = useMessages();
  const formatTime = useMessageTimeFormatter();
  const { height } = useWindowDimensions();
  const [expanded, setExpanded] = useState(false);
  const keyboardHeight = useKeyboardState((keyboard) => keyboard.height);
  const focused = useIsFocused();
  const sidebar = usePaneRole() === "sidebar";
  const active = useAppActive();
  const history = useCommaConversation(
    props,
    active && (focused || sidebar),
    appAtomRegistry,
    serverEnvironment,
  );
  if (!history.allowed) return null;
  const moreLabel = history.loading
    ? m(msg("Loading…"))
    : history.failed
      ? m(msg("Retry"))
      : m(msg("Older messages"));
  return (
    <View className="gap-1">
      <View className="flex-row items-center gap-4">
        <Text className="flex-1 font-t3-bold text-sm text-foreground" numberOfLines={1}>
          {m(msg("Conversation"))}
        </Text>
        <Pressable
          accessibilityRole="button"
          disabled={history.loading}
          onPress={history.refresh}
          className="min-h-[44px] min-w-[44px] items-center justify-center"
        >
          <Text className="font-sans text-sm text-primary-text">
            {history.loading && history.messages.length ? m(msg("Loading…")) : m(msg("Refresh"))}
          </Text>
        </Pressable>
        {history.messages.length > 0 && (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            className="min-h-[44px] min-w-[44px] items-center justify-center"
            onPress={() => {
              setExpanded(!expanded);
            }}
          >
            <Text className="font-sans text-sm text-primary-text">
              {expanded ? m(msg("Collapse")) : m(msg("Expand"))}
            </Text>
          </Pressable>
        )}
      </View>
      {history.messages.length === 0 ? (
        <Text className="font-sans text-sm text-foreground-muted">
          {history.loading
            ? m(msg("Loading…"))
            : history.failed
              ? m(msg("Conversation unavailable"))
              : m(msg("No messages yet"))}
        </Text>
      ) : (
        <ScrollView
          key={history.revision}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="never"
          style={{
            maxHeight: expanded ? Math.max(200, (height - keyboardHeight) * 0.54) : 160,
            transform: [{ scaleY: -1 }],
          }}
          scrollEventThrottle={64}
          onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
            history.onScroll(
              contentOffset.y,
              contentSize.height - layoutMeasurement.height - contentOffset.y < 60,
            );
          }}
        >
          {history.messages.map((message) => (
            <View key={message.id} style={{ transform: [{ scaleY: -1 }] }} className="gap-1 py-1.5">
              <View className="flex-row items-center gap-2">
                <Text
                  className={
                    message.isFromMe
                      ? "flex-1 font-t3-bold text-xs text-primary-text"
                      : "flex-1 font-t3-bold text-xs text-foreground"
                  }
                  numberOfLines={1}
                >
                  {message.isFromMe ? m(msg("You")) : message.sender || props.item.recipientName}
                </Text>
                <Text className="font-sans text-xs text-foreground-muted">
                  {formatTime(new Date(message.sentAt).toISOString())}
                </Text>
              </View>
              <Text selectable className="font-sans text-sm leading-5 text-foreground">
                {[message.text, ...message.attachments].filter(Boolean).join("\n") ||
                  m(msg("Message unavailable"))}
              </Text>
            </View>
          ))}
          {history.hasOlder && (
            <Pressable
              accessibilityRole="button"
              disabled={history.loading}
              onPress={history.loadOlder}
              style={{ transform: [{ scaleY: -1 }] }}
              className="min-h-[44px] min-w-[44px] items-center justify-center"
            >
              <Text className="font-sans text-sm text-primary-text">{moreLabel}</Text>
            </Pressable>
          )}
        </ScrollView>
      )}
    </View>
  );
}
