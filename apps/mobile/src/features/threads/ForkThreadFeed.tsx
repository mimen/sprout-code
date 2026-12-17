import type { ComponentProps, ReactNode } from "react";
import { useAtomValue } from "@effect/atom-react";
import { ScrollView, View } from "react-native";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { forkInbox } from "../../state/fork-inbox";
import { CommaDraftCard } from "./CommaDraftCard";
import { QuestionText } from "./PendingUserInputCard";
import { SecretRequestCard } from "./SecretRequestCard";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import type { ForkInboxBarProps } from "./ForkInboxBar";
import { InboxContext } from "./ForkTimelineRequest";
import { ThreadFeed } from "./ThreadFeed";
import { ForkRequestReader } from "./ForkRequestReader";

function DraftReader({
  workspaceRoot,
  ...props
}: ComponentProps<typeof CommaDraftCard> & { workspaceRoot: string | null }) {
  const { drafts } = useAtomValue(forkInbox.inboxAtom);
  const context = drafts
    .find(
      (draft) =>
        draft.environmentId === props.environmentId &&
        draft.threadId === props.threadId &&
        draft.turnItemId === props.projectedItem.item.id,
    )
    ?.context.join("\n\n");
  return (
    <>
      {context && (
        <QuestionText
          markdown={context}
          environmentId={props.environmentId}
          threadId={props.threadId}
          workspaceRoot={workspaceRoot}
          setDirection={undefined}
          preserveSoftBreaks
        />
      )}
      <CommaDraftCard {...props} />
    </>
  );
}

export function ForkThreadFeed({
  inboxBar,
  readerTop,
  keyboardHeight,
  children,
  ...feed
}: Omit<ComponentProps<typeof ThreadFeed>, "feed"> & {
  readonly children: ReactNode;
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
        {children}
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
          {inboxBar?.card ? (
            <ScrollView
              key={JSON.stringify([feed.environmentId, feed.threadId, inboxBar.card.item.id])}
              className="min-h-0 flex-1"
              keyboardDismissMode="on-drag"
              keyboardShouldPersistTaps="handled"
              contentContainerClassName="grow items-center justify-end"
            >
              <View className="w-full gap-3 px-4 py-2" style={{ maxWidth: feed.contentMaxWidth }}>
                {inboxBar.card.item.type === "comma_draft" ? (
                  <DraftReader
                    environmentId={feed.environmentId}
                    threadId={feed.threadId}
                    projectedItem={inboxBar.card}
                    workspaceRoot={feed.workspaceRoot ?? null}
                  />
                ) : (
                  <SecretRequestCard
                    environmentId={feed.environmentId}
                    threadId={feed.threadId}
                    projectedItem={inboxBar.card}
                    iconColor={iconColor}
                  />
                )}
              </View>
            </ScrollView>
          ) : (
            <ForkRequestReader
              due={inboxBar?.task && "item" in inboxBar.task ? inboxBar.task.item.due : undefined}
              environmentId={feed.environmentId}
              threadId={feed.threadId}
              responding={inboxBar?.responding}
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
