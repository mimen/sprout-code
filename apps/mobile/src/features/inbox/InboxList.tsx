import { LegendList } from "@legendapp/list/react-native";
import {
  forkInboxStanding,
  forkInboxUpdateId,
} from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxGrouping,
  type ForkInboxLine,
  forkInboxLines,
  type ForkInboxReach,
  type ForkInboxUpdateEntry,
  groupForkInbox,
  matchesForkInboxSearch,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { forkInboxStamp } from "@t3tools/client-runtime/state/fork-inbox-text";
import type { ScopedThreadRef } from "@t3tools/contracts";
import IconServerOff from "@tabler/icons-react-native/IconServerOff";
import { Atom } from "effect/reactivity";
import { useAtom } from "@effect/atom-react";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { Platform, Pressable, useWindowDimensions, View } from "react-native";
import type { SwipeableMethods } from "react-native-gesture-handler/ReanimatedSwipeable";
import { withUniwind } from "uniwind";

import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { useControlTheme } from "../../components/ui/useControlTheme";
import { environmentCatalog } from "../../connection/catalog";
import { NativeScrollView } from "../../native/NativeScrollViewMarker";
import { appAtomRegistry } from "../../state/atom-registry";
import { inboxActions, inboxAtoms, useForkInbox, useInboxBots } from "../../state/fork-inbox-list";
import { useAtomCommand } from "../../state/use-atom-command";
import { SwipeableScrollGateProvider, useSwipeableScrollGate } from "../home/thread-swipe-actions";
import { CustomSnoozeSheet } from "../threads/CustomSnoozeSheet";
import { useInboxKinds, useInboxTime } from "./InboxFacts";
import { InboxListControls } from "./InboxListControls";
import {
  InboxAside,
  InboxEntryRow,
  InboxFold,
  InboxHeading,
  InboxLine,
  InboxPill,
} from "./InboxRow";
import { InboxToast } from "./InboxToast";

/** How the list is grouped, which is also the order the arrows on an entry follow. */
export const inboxGroupingAtom = Atom.make<ForkInboxGrouping>("priority").pipe(Atom.keepAlive);
const ServerOff = withUniwind(IconServerOff);
type Machine = ForkInboxReach["unreached"][number];

type Line =
  | ForkInboxLine<ForkInboxEntry>
  | { readonly type: "machine"; readonly id: string; readonly machine: Machine }
  | {
      readonly type: "update";
      readonly id: string;
      readonly update: ForkInboxUpdateEntry;
      readonly last: boolean;
    }
  | { readonly type: "updates"; readonly id: string; readonly count: number }
  | { readonly type: "more"; readonly id: string; readonly count: number }
  | {
      readonly type: "aside";
      readonly id: "snoozed" | "waiting";
      readonly count: number;
      readonly open: boolean;
      readonly first: boolean;
    };

/** Everything bots need the user for, in one list. Its host brings the bar and the search. */
export function InboxList(props: {
  readonly search: string;
  readonly topInset: number;
  readonly bottomInset: number;
  readonly initialScrollOffset?: number;
  readonly onScrollOffset?: (offset: number) => void;
  readonly onOpen: (entryId: string) => void;
  /** Null opens every update but the one already in the list. */
  readonly onOpenUpdates: (only: string | null) => void;
  readonly onShowInChat: (entry: ForkInboxEntry) => void;
  readonly onOpenThread: (ref: ScopedThreadRef) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const formatTime = useInboxTime();
  const { width } = useWindowDimensions();
  const { colors } = useControlTheme();
  const inbox = useForkInbox();
  const bots = useInboxBots();
  const kinds = useInboxKinds();
  const [grouping, setGrouping] = useAtom(inboxGroupingAtom);
  const [quickOnly, setQuickOnly] = useState(false);
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [openAsides, setOpenAsides] = useState<ReadonlySet<string>>(new Set());
  const [snoozing, setSnoozing] = useState<ForkInboxEntry | null>(null);
  const openSwipeable = useRef<SwipeableMethods | null>(null);
  const { swipeEnabled, scrollGateHandlers } = useSwipeableScrollGate({
    onScroll: (event) => props.onScrollOffset?.(Math.max(0, event.nativeEvent.contentOffset.y)),
    onScrollBeginDrag: () => openSwipeable.current?.close(),
  });
  const retryNow = useAtomCommand(environmentCatalog.retryNow, "environment retry");

  const { nowMs, reach } = inbox;
  const search = props.search.trim();
  const quick = inbox.open.filter((entry) => entry.quick);
  const visible = (quickOnly ? quick : inbox.open).filter(
    (entry) =>
      search === "" || matchesForkInboxSearch(entry, bots.name(forkInboxBotKey(entry)), search),
  );
  const standing = forkInboxStanding(inbox);
  const plain = search === "" && !quickOnly;
  const [first, ...rest] = inbox.updates;
  const asides = (["snoozed", "waiting"] as const).filter((id) => inbox[id].length > 0);
  const lines: Line[] = [
    ...reach.unreached.map((machine) => ({
      type: "machine" as const,
      id: `machine:${machine.environmentId}`,
      machine,
    })),
    ...(plain && first
      ? [
          {
            type: "update" as const,
            id: forkInboxUpdateId(first),
            update: first,
            last: rest.length === 0,
          },
        ]
      : []),
    ...(plain && rest.length
      ? [{ type: "updates" as const, id: "updates", count: rest.length }]
      : []),
    ...forkInboxLines(groupForkInbox(visible, grouping, nowMs), {
      nowMs,
      unfolded,
      fold: search === "",
    }),
    ...(inbox.more > 0 ? [{ type: "more" as const, id: "more", count: inbox.more }] : []),
    ...(plain
      ? asides.flatMap((id, index): Line[] => {
          const open = openAsides.has(id);
          return [
            { type: "aside", id, count: inbox[id].length, open, first: index === 0 },
            ...(open
              ? inbox[id].map((entry) => ({
                  type: "entry" as const,
                  id: forkInboxEntryId(entry),
                  entry,
                }))
              : []),
          ];
        })
      : []),
  ];
  const toggle = (set: typeof setUnfolded, id: string) =>
    set((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const groupLabel = (key: string) => {
    if (key === "other") return gt({ context: "group of single items" })`Other`;
    if (grouping === "kind") return kinds(key).many;
    if (grouping === "bot") return bots.name(key);
    return key === "today" ? gt`Today` : key === "week" ? gt`This week` : gt`Whenever`;
  };

  /** Only the time says it for today. */
  const reachedAt = (at: number) => {
    const iso = new Date(at).toISOString();
    return new Date(at).toDateString() === new Date(nowMs).toDateString()
      ? formatTime(iso)
      : forkInboxStamp(iso, { nowMs, locale, formatTime, m });
  };

  const renderLine = (line: Line) => {
    switch (line.type) {
      case "group":
        return <InboxHeading label={groupLabel(line.key)} count={line.count} />;
      case "fold":
        return (
          <InboxFold
            label={
              line.open
                ? gt`Show fewer from ${{ bot: bots.name(line.bot) }}`
                : gt`${{ count: line.count }} more from ${{ bot: bots.name(line.bot) }}`
            }
            open={line.open}
            onPress={() => toggle(setUnfolded, line.id)}
          />
        );
      case "entry":
        return (
          <InboxEntryRow
            entry={line.entry}
            bots={bots}
            nowMs={nowMs}
            width={width}
            backgroundColor={colors["--color-screen"]}
            onOpen={(entry) => props.onOpen(forkInboxEntryId(entry))}
            onShowInChat={props.onShowInChat}
            onCustomSnooze={setSnoozing}
            onSwipeableWillOpen={(methods) => {
              if (openSwipeable.current !== methods) openSwipeable.current?.close();
              openSwipeable.current = methods;
            }}
          />
        );
      case "machine":
        return (
          <View className="mb-1 border-b border-border pb-1.5">
            <InboxLine
              icon={<ServerOff size={18} colorClassName="accent-icon-muted" />}
              title={gt`Could not reach ${{ machines: line.machine.label }}`}
              subtitle={
                line.machine.reachedAt === undefined
                  ? ""
                  : gt`Last reached ${{
                      time: reachedAt(line.machine.reachedAt),
                    }}`
              }
              trailing={
                <InboxPill
                  label={gt`Try again`}
                  onPress={() => {
                    const { environmentId } = line.machine;
                    void retryNow(environmentId).then(() =>
                      inboxAtoms.refresh(appAtomRegistry, environmentId),
                    );
                  }}
                />
              }
            />
          </View>
        );
      case "update":
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={line.update.text}
            className={line.last ? "mb-1 border-b border-border pb-1.5" : undefined}
            onPress={() => props.onOpenUpdates(line.id)}
          >
            <InboxLine
              small
              icon={
                <SymbolView
                  name="bubble.left"
                  size={18}
                  weight="medium"
                  tintColorClassName="accent-icon-muted"
                />
              }
              title={line.update.text}
              subtitle={bots.name(forkInboxBotKey(line.update))}
              trailing={
                <InboxPill
                  label={gt`Got it`}
                  onPress={() => inboxActions.acknowledge([line.update], line.update.text)}
                />
              }
            />
          </Pressable>
        );
      case "updates":
        return (
          <Pressable
            accessibilityRole="button"
            className="mb-1 h-11 flex-row items-center gap-2 border-b border-border pl-[52px] pr-5 active:opacity-60"
            onPress={() => props.onOpenUpdates(null)}
          >
            <AppText textRole="footnote" className="flex-1 text-foreground-muted">
              {gt`More updates`}
            </AppText>
            <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
              {String(line.count)}
            </AppText>
            <SymbolView
              name="chevron.right"
              size={11}
              weight="semibold"
              tintColorClassName="accent-foreground-muted"
            />
          </Pressable>
        );
      case "more":
        return (
          <AppText textRole="footnote" className="px-5 py-3 text-foreground-muted">
            {gt`${{ count: line.count }} more are not shown.`}
          </AppText>
        );
      case "aside":
        return (
          <InboxAside
            label={
              line.id === "snoozed"
                ? gt({ context: "sidebar section" })`Snoozed`
                : gt`Waiting on others`
            }
            count={line.count}
            open={line.open}
            first={line.first}
            onPress={() => toggle(setOpenAsides, line.id)}
          />
        );
    }
  };

  const nothing =
    standing === "loading" ? (
      <AppActivityIndicator
        colorClassName="accent-icon-muted"
        accessibilityLabel={gt`Loading inbox…`}
      />
    ) : standing === "clear" ? (
      <>
        <SymbolView
          name="checkmark"
          size={26}
          weight="medium"
          tintColorClassName="accent-adaptive-emerald-600-400"
        />
        <AppText textRole="title" className="font-t3-medium">{gt`Inbox cleared`}</AppText>
      </>
    ) : standing === "open" && visible.length === 0 && !plain ? (
      <AppText className="text-foreground-muted">{gt`No results`}</AppText>
    ) : null;
  const controls = standing === "open" || quickOnly;

  return (
    <View className="flex-1 bg-screen">
      <View style={{ paddingTop: props.topInset }}>
        {controls ? (
          <InboxListControls
            total={inbox.open.length}
            quick={quick.length}
            quickOnly={quickOnly}
            onQuickOnly={setQuickOnly}
            grouping={grouping}
            onGrouping={setGrouping}
          />
        ) : null}
      </View>
      {lines.length === 0 ? null : (
        <SwipeableScrollGateProvider enabled={swipeEnabled}>
          <LegendList<Line>
            data={lines}
            renderItem={({ item }) => renderLine(item)}
            keyExtractor={(line) => line.id}
            getItemType={(line) => line.type}
            estimatedItemSize={56}
            drawDistance={400}
            recycleItems
            extraData={[nowMs, unfolded]}
            stickyHeaderIndices={lines.flatMap((line, index) =>
              line.type === "group" ? [index] : [],
            )}
            renderScrollComponent={Platform.OS === "ios" ? NativeScrollView : undefined}
            contentInsetAdjustmentBehavior="never"
            initialScrollOffset={props.initialScrollOffset}
            contentContainerStyle={{ paddingBottom: props.bottomInset }}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={Platform.OS !== "android"}
            style={{ flex: 1 }}
            {...scrollGateHandlers}
            scrollEventThrottle={16}
          />
        </SwipeableScrollGateProvider>
      )}
      {nothing ? (
        <View
          pointerEvents="none"
          className="absolute inset-x-0 items-center justify-center gap-3.5"
          style={{ top: props.topInset + 40, bottom: props.bottomInset }}
        >
          {nothing}
        </View>
      ) : null}
      <InboxToast
        bottom={props.bottomInset}
        onReturned={props.onOpen}
        onOpenThread={props.onOpenThread}
      />
      {snoozing ? (
        <CustomSnoozeSheet
          onClose={() => setSnoozing(null)}
          onSnooze={(until) => void inboxActions.snoozeEntry(snoozing, until)}
        />
      ) : null}
    </View>
  );
}
