import { useAtomValue } from "@effect/atom-react";
import { forkInboxUpdateId } from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  forkInboxBotKey,
  type ForkInboxUpdateEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkInboxReply } from "@t3tools/contracts";
import { msg } from "gt-i18n";
import { useRoute } from "nitro-ui-navigation";
import { Text, View } from "nitro-ui-renderer";

import { m as mNow, useMessages } from "../../i18n/messages.ts";
import { openUrl } from "../../platform/native.ts";
import type { DetailRoutes } from "../../routes.ts";
import {
  inboxActions,
  inboxSession,
  useForkInboxView,
  useInboxBots,
} from "../../state/forkInboxList.ts";
import { useListBottomPadding } from "../../ui/bottomInsets.ts";
import { Button } from "../../ui/Button.tsx";
import { NavigationBar } from "../../ui/NavigationBar.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useTheme } from "../../ui/theme.ts";
import { prompt } from "../../ui/uikit.ts";
import { InboxCard } from "./InboxCard.tsx";
import { InboxPill } from "./InboxRow.tsx";
import { useInboxNavigation } from "./useInboxNavigation.ts";

/** fork: inbox. News that asks nothing: read it, answer it if you like, and it is gone. */
export function InboxUpdatesScreen() {
  const { only } = useRoute().params as DetailRoutes["ForkInboxUpdates"];
  const m = useMessages();
  const theme = useTheme();
  const bottom = useListBottomPadding(24);
  const inbox = useForkInboxView();
  const bots = useInboxBots();
  const errors = useAtomValue(inboxSession.stateAtom, (state) => state.errors);
  const { navigation } = useInboxNavigation();
  const updates =
    only === undefined
      ? inbox.updates.slice(inbox.updates.length > 1 ? 1 : 0)
      : inbox.updates.filter((update) => forkInboxUpdateId(update) === only);
  const read = (done: readonly ForkInboxUpdateEntry[], label: string, text?: string) => {
    inboxActions.acknowledge(done, label, text);
    if (done.length === updates.length) navigation.goBack();
  };
  const reply = async (update: ForkInboxUpdateEntry, bot: string) => {
    const words = await prompt({
      title: mNow(msg`Reply to ${{ bot }}`),
      initialValue: "",
      confirmText: mNow(msg("Send reply")),
    });
    if (words?.trim()) read([update], update.text, forkInboxReply(update.text, words));
  };
  return (
    <View layout={{ flex: 1 }} style={{ background: theme.screen }}>
      <NavigationBar title={{ text: m(msg("Updates")) }} />
      <ScrollPage paddingTop={8} paddingBottom={bottom} paddingHorizontal={16}>
        <InboxCard
          footerEnd
          footer={
            updates.length > 1 ? (
              <Button
                compact
                tone="primary"
                label={m(msg`Got it, all ${{ count: updates.length }}`)}
                onPress={() => read(updates, m(msg`${{ count: updates.length }} updates`))}
              />
            ) : null
          }
        >
          {updates.map((update, index) => {
            const id = forkInboxUpdateId(update);
            const bot = bots.name(forkInboxBotKey(update));
            const error = errors.get(id);
            const { url } = update;
            const text = (
              <Text
                fontSize={16}
                lineHeight={23}
                fontWeight="medium"
                color={url ? theme.primaryText : theme.foreground}
                numberOfLines={0}
              >
                {update.text}
              </Text>
            );
            return (
              <View key={id}>
                {index > 0 ? (
                  <View layout={{ height: 1 }} style={{ background: theme.border }} />
                ) : null}
                <View layout={{ gap: 8, paddingHorizontal: 16, paddingVertical: 12 }}>
                  <View>
                    {url ? <Pressable onPress={() => openUrl(url)}>{text}</Pressable> : text}
                    <Text fontSize={14} color={theme.muted}>
                      {bot}
                    </Text>
                  </View>
                  {error ? (
                    <Text fontSize={14} color={theme.danger} numberOfLines={0}>
                      {error}
                    </Text>
                  ) : null}
                  <View layout={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
                    <InboxPill label={m(msg("Reply"))} onPress={() => void reply(update, bot)} />
                    <InboxPill
                      label={m(msg("Got it"))}
                      onPress={() => read([update], update.text)}
                    />
                  </View>
                </View>
              </View>
            );
          })}
        </InboxCard>
      </ScrollPage>
    </View>
  );
}
