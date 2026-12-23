import { useAtomValue } from "@effect/atom-react";
import {
  canDismissForkInboxEntry,
  canSnoozeForkInboxEntry,
  canStartForkInboxThread,
  forkInboxBotKey,
  type ForkInboxEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import type { MenuAction } from "@react-native-menu/menu";
import { useGT, useMessages } from "gt-react-native";

import * as Dialog from "../../components/ui/Dialog";
import { inboxActions, type InboxBots } from "../../state/fork-inbox-list";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import {
  resolveThreadListSnoozeMenuSelection,
  resolveThreadListSnoozePresets,
} from "../threads/threadList";

export type InboxMenuAction = MenuAction & {
  readonly subactions?: readonly MenuAction[];
};

/**
 * What can be done with an entry besides answering it, the same from its row, a swipe and its page.
 * `run` takes the id of a chosen action and says whether it was one of these.
 */
export function useInboxEntryMenu(props: {
  readonly entry: ForkInboxEntry;
  readonly bots: InboxBots;
  readonly nowMs: number;
  readonly onShowInChat: (entry: ForkInboxEntry) => void;
  readonly onCustomSnooze: (entry: ForkInboxEntry) => void;
  /** It left the list by the user's hand. */
  readonly onClosed: (entry: ForkInboxEntry) => void;
}) {
  const { entry, nowMs } = props;
  const { environmentId } = entry;
  const gt = useGT();
  const m = useMessages();
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const presetSettings = useAtomValue(
    serverEnvironment.configValueAtom(environmentId),
    (config) => config?.settings.snoozePresets,
  );
  const attributes = { disabled: !canOperate };
  const canSnooze = canSnoozeForkInboxEntry(entry) && !entry.snoozedUntil;
  const presets = canSnooze
    ? resolveThreadListSnoozePresets(
        { secondary: "snooze", now: new Date(nowMs).toISOString(), presets: presetSettings },
        m,
      ).filter(({ id }) => id !== "indefinite")
    : [];
  const snooze: MenuAction[] = canSnooze
    ? [
        ...presets.map((preset) => ({
          id: `snooze:${preset.id}`,
          title: preset.label,
          subtitle: preset.whenLabel,
          attributes,
        })),
        {
          id: "custom",
          title: "",
          displayInline: true,
          subactions: [
            {
              id: "snooze:custom",
              title: gt({ context: "custom snooze time" })`Custom…`,
              attributes,
            },
          ],
        },
      ]
    : [];
  const dismiss: MenuAction[] = canDismissForkInboxEntry(entry)
    ? [{ id: "dismiss", title: gt`Dismiss`, image: "xmark", attributes }]
    : [];
  const actions: MenuAction[] = [
    ...(entry.snoozedUntil
      ? [
          {
            id: "wake",
            title: gt({ context: "verb, end a snooze now" })`Wake`,
            subtitle: snoozeWakeLabel(
              entry.snoozedUntil,
              { now: new Date(nowMs).toISOString() },
              m,
            ),
            image: "clock",
            attributes,
          },
        ]
      : []),
    ...(canSnooze
      ? [
          {
            id: "snooze",
            title: gt({ context: "verb, snooze the thread" })`Snooze`,
            image: "clock",
            attributes,
            subactions: snooze,
          },
        ]
      : []),
    ...(entry.startedThreadId
      ? [
          {
            id: "take-back",
            title: gt`Take back`,
            image: "arrow.uturn.backward",
            attributes,
          },
        ]
      : []),
    ...(canStartForkInboxThread(entry)
      ? [{ id: "start-thread", title: gt`Start thread`, image: "plus.bubble", attributes }]
      : []),
    { id: "show-in-chat", title: gt`Show in chat`, image: "arrow.up.right" },
  ];
  const run = (event: string): void => {
    if (event === "show-in-chat") return props.onShowInChat(entry);
    if (!canOperate) return;
    if (event === "wake") return void inboxActions.wake(entry);
    if (event === "take-back") return void inboxActions.takeBack(entry);
    if (event === "dismiss") {
      void inboxActions.dismissEntry(entry).then((dismissed) => {
        if (dismissed) props.onClosed(entry);
      });
      return;
    }
    if (event === "start-thread") {
      void inboxActions
        .startThreadForEntry(entry, props.bots.name(forkInboxBotKey(entry)))
        .then((started) => {
          // A secret stays in the list: only its own card can collect it.
          if (started && entry.type !== "secret") props.onClosed(entry);
        });
      return;
    }
    if (event === "snooze:custom") return props.onCustomSnooze(entry);
    const selection = resolveThreadListSnoozeMenuSelection(
      { event, displayedPresets: presets, now: new Date(), presets: presetSettings },
      m,
    );
    if (selection._tag === "selected") {
      void inboxActions.snoozeEntry(entry, selection.preset.snoozedUntil);
      props.onClosed(entry);
    } else if (selection._tag === "expired")
      Dialog.alert(gt`Could not snooze it`, gt`That snooze time has passed. Choose another time.`);
  };
  return { actions, dismiss, snooze, canOperate, run };
}
