import { useAtomValue } from "@effect/atom-react";
import type { StaticScreenProps } from "@react-navigation/native";
import { forkInboxUpdateId } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  forkInboxBotKey,
  type ForkInboxUpdateEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkInboxReply } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useState } from "react";
import { Keyboard, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppBar } from "../../components/ui/AppBar";
import { AppText, AppTextInput } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { cn } from "../../lib/cn";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import {
  inboxActions,
  inboxSession,
  useForkInbox,
  useInboxBots,
} from "../../state/fork-inbox-list";
import { QUESTION_CARD } from "../threads/ForkQuestionCard";
import { InboxPill } from "./InboxRow";
import { InboxToast } from "./InboxToast";
import { useInboxNavigation } from "./useInboxNavigation";

/** News that asks nothing: read it, answer it if you like, and it is gone. */
export function InboxUpdatesScreen({
  route,
}: StaticScreenProps<{ readonly only?: string } | undefined>) {
  const gt = useGT();
  const insets = useSafeAreaInsets();
  const inbox = useForkInbox();
  const bots = useInboxBots();
  const errors = useAtomValue(inboxSession.stateAtom, (state) => state.errors);
  const { navigation, openEntry, openThread } = useInboxNavigation();
  const [replying, setReplying] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const only = route.params?.only;
  const updates =
    only === undefined
      ? inbox.updates.slice(inbox.updates.length > 1 ? 1 : 0)
      : inbox.updates.filter((update) => forkInboxUpdateId(update) === only);
  const read = (done: readonly ForkInboxUpdateEntry[], label: string, text?: string) => {
    inboxActions.acknowledge(done, label, text);
    Keyboard.dismiss();
    setReplying(null);
    setReply("");
    if (done.length === updates.length) navigation.goBack();
  };
  return (
    <>
      <AppBar title={gt`Updates`} onBack={() => navigation.goBack()} />
      <ScreenContent>
        <ScreenScrollView
          className="flex-1 bg-screen"
          contentInsetAdjustmentBehavior="automatic"
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            paddingHorizontal: 16,
            paddingTop: 8,
            paddingBottom: insets.bottom + 24,
          }}
        >
          <View className={QUESTION_CARD}>
            {updates.map((update, index) => {
              const id = forkInboxUpdateId(update);
              const bot = bots.name(forkInboxBotKey(update));
              const error = errors.get(id);
              const { url } = update;
              return (
                <View
                  key={id}
                  className={cn("gap-2 px-4 py-3", index > 0 && "border-t border-border")}
                >
                  <View>
                    <AppText
                      textRole="body"
                      className={cn("font-t3-medium", url && "text-primary-text")}
                      {...(url
                        ? {
                            accessibilityRole: "link" as const,
                            onPress: () => void tryOpenExternalUrl(url, "external-link"),
                          }
                        : {})}
                    >
                      {update.text}
                    </AppText>
                    <AppText textRole="footnote" className="text-foreground-muted">
                      {bot}
                    </AppText>
                  </View>
                  {replying === id ? (
                    <AppTextInput
                      autoFocus
                      multiline
                      accessibilityLabel={gt`Reply to ${{ bot }}`}
                      placeholder={gt`Reply to ${{ bot }}`}
                      value={reply}
                      onChangeText={setReply}
                    />
                  ) : null}
                  {error ? (
                    <AppText
                      accessibilityRole="alert"
                      textRole="footnote"
                      className="text-danger-foreground"
                    >
                      {error}
                    </AppText>
                  ) : null}
                  <View className="flex-row justify-end gap-2">
                    {replying === id ? (
                      <InboxPill
                        label={gt`Send reply`}
                        disabled={!reply.trim()}
                        onPress={() =>
                          read([update], update.text, forkInboxReply(update.text, reply))
                        }
                      />
                    ) : (
                      <InboxPill
                        label={gt`Reply`}
                        onPress={() => {
                          setReplying(id);
                          setReply("");
                        }}
                      />
                    )}
                    <InboxPill label={gt`Got it`} onPress={() => read([update], update.text)} />
                  </View>
                </View>
              );
            })}
            {updates.length > 1 ? (
              <View className="flex-row justify-end border-t border-border bg-subtle px-2.5 py-2">
                <Button
                  size="compact"
                  tone="primary"
                  label={gt`Got it, all ${{ count: updates.length }}`}
                  onPress={() => read(updates, gt`${{ count: updates.length }} updates`)}
                />
              </View>
            ) : null}
          </View>
        </ScreenScrollView>
        <InboxToast bottom={insets.bottom + 16} onReturned={openEntry} onOpenThread={openThread} />
      </ScreenContent>
    </>
  );
}
