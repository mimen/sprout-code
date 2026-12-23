import { useAtomValue } from "@effect/atom-react";
import {
  type ForkInboxBriefingEntry,
  forkInboxBriefingId,
} from "@t3tools/client-runtime/state/fork-inbox-briefings";
import {
  forkInboxClosing,
  type ForkInboxQuestionItem,
  forkInboxStamp,
  forkInboxVersions,
} from "@t3tools/client-runtime/state/fork-inbox-text";
import { forkInboxVersionId } from "@t3tools/client-runtime/state/fork-inbox-list";
import { recommendedOption } from "@t3tools/client-runtime/work-log/thread-feed";
import * as DateTime from "effect/DateTime";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { GlassSurface } from "../../components/ui/GlassSurface";
import { cn } from "../../lib/cn";
import { inboxSession, useForkInbox } from "../../state/fork-inbox-list";
import { QUESTION_CARD } from "../threads/ForkQuestionCard";
import { useInboxTime } from "./InboxFacts";
import { InboxPill } from "./InboxRow";
import { useInboxNavigation } from "./useInboxNavigation";

export function InboxItemError({
  entry,
}: {
  readonly entry: Parameters<typeof forkInboxVersionId>[0];
}) {
  const error = useAtomValue(inboxSession.stateAtom, (state) =>
    state.errors.get(forkInboxVersionId(entry)),
  );
  return error ? (
    <AppText accessibilityRole="alert" textRole="footnote" className="text-danger-foreground">
      {error}
    </AppText>
  ) : null;
}

/** Floats over the page and leads to what is further down. */
export function InboxJumpButton(props: {
  readonly label: string;
  /** It counts what waits for the user. */
  readonly counts?: boolean;
  readonly onPress: () => void;
}) {
  return (
    <View pointerEvents="box-none" className="items-center">
      <GlassSurface style={{ borderRadius: 22 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={props.label}
          className="min-h-11 flex-row items-center gap-2 px-5 py-1 active:opacity-60"
          onPress={props.onPress}
        >
          <SymbolView
            name="arrow.down"
            size={15}
            weight="medium"
            tintColorClassName="accent-foreground"
          />
          <AppText
            textRole="footnote"
            className={cn(
              "font-t3-medium tabular-nums",
              props.counts && "text-adaptive-indigo-600-300",
            )}
          >
            {props.label}
          </AppText>
        </Pressable>
      </GlassSurface>
    </View>
  );
}

/** From a question to the newest report that names it, unread or past. */
export function InboxReportLink({ report }: { readonly report: ForkInboxBriefingEntry }) {
  const { briefings } = useForkInbox();
  const { openPastReports, openReportOver } = useInboxNavigation();
  const id = forkInboxBriefingId(report);
  const unread = briefings.some((briefing) => forkInboxBriefingId(briefing) === id);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={report.report}
      hitSlop={12}
      className="ml-auto shrink flex-row items-center gap-1 active:opacity-60"
      onPress={() => (unread ? openReportOver(id) : openPastReports(report, id))}
    >
      <SymbolView
        name="doc.text"
        size={13}
        weight="medium"
        tintColorClassName="accent-primary-text"
      />
      <AppText
        textRole="footnote"
        numberOfLines={1}
        className="shrink font-t3-medium text-primary-text"
      >
        {report.report}
      </AppText>
    </Pressable>
  );
}

export function useInboxStamp(nowMs: number) {
  const m = useMessages();
  const locale = useLocale();
  const formatTime = useInboxTime();
  return (iso: string) => forkInboxStamp(iso, { nowMs, locale, formatTime, m });
}

function HistoryLine(props: { readonly by: string; readonly at: string; readonly text: string }) {
  return (
    <View className="py-2">
      <View className="flex-row justify-between gap-3">
        <AppText textRole="footnote" numberOfLines={1} className="shrink text-foreground-muted">
          {props.by}
        </AppText>
        <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
          {props.at}
        </AppText>
      </View>
      <AppText selectable textRole="body">
        {props.text}
      </AppText>
    </View>
  );
}

function Versions(props: {
  readonly item: ForkInboxQuestionItem;
  readonly bot: string;
  readonly nowMs: number;
}) {
  const stamp = useInboxStamp(props.nowMs);
  return forkInboxVersions(props.item, useMessages()).map(({ id, at, text }) => (
    <HistoryLine key={id} by={props.bot} at={at ? stamp(at) : ""} text={text} />
  ));
}

/** The wordings a request had before this one. */
export function InboxEarlierVersions(props: {
  readonly item: ForkInboxQuestionItem;
  readonly bot: string;
  readonly nowMs: number;
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  if (!props.item.forkPriorQuestions?.length) return null;
  return (
    <View className="px-1">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className="min-h-[44px] flex-row items-center gap-1.5 self-start active:opacity-60"
        onPress={() => setOpen(!open)}
      >
        <SymbolView
          name={open ? "chevron.down" : "chevron.right"}
          size={10}
          weight="semibold"
          tintColorClassName="accent-foreground-muted"
        />
        <AppText textRole="footnote" className="text-foreground-muted">
          {gt`Earlier versions`}
        </AppText>
      </Pressable>
      {open ? <Versions {...props} /> : null}
    </View>
  );
}

/** What a request that is over asked, and what was chosen. `children` close the card. */
export function InboxClosedAnswer(props: {
  readonly item: ForkInboxQuestionItem;
  readonly bot: string;
  readonly children?: ReactNode;
}) {
  const { item, bot } = props;
  const m = useMessages();
  const question = item.questions[0];
  const { chosen, typed } = forkInboxClosing(item, { bot, fromHistory: true, m });
  const done = item.status === "completed";
  const option = (label: string, picked: boolean): ReactNode => (
    <View
      key={label}
      className={cn(
        "flex-row items-center gap-3 py-[7px]",
        picked ? "mx-2 rounded-xl bg-adaptive-emerald-500-a12-a16 pl-2.5 pr-2" : "pl-11 pr-4",
      )}
    >
      {picked ? (
        <SymbolView
          name="checkmark"
          size={14}
          weight="medium"
          tintColorClassName="accent-adaptive-emerald-600-400"
        />
      ) : null}
      <AppText
        textRole="body"
        className={cn("shrink", picked ? "font-t3-medium" : "text-foreground-muted")}
      >
        {label}
      </AppText>
    </View>
  );
  return (
    <View className={cn(QUESTION_CARD, !props.children && "pb-2.5")}>
      <View className="flex-row items-start gap-2 px-4 pb-1.5 pt-3.5">
        <View className="h-[23px] justify-center">
          <SymbolView
            name={done ? "checkmark.circle" : "minus.circle"}
            size={18}
            weight="medium"
            tintColorClassName={
              done ? "accent-adaptive-emerald-600-400" : "accent-foreground-muted"
            }
          />
        </View>
        <AppText selectable textRole="body" className="min-w-0 flex-1 font-t3-medium">
          {question?.question}
        </AppText>
      </View>
      {(question?.options ?? []).map((candidate) =>
        option(
          recommendedOption(candidate).label,
          chosen.includes(candidate.value ?? candidate.label),
        ),
      )}
      {done ? typed.map((answer) => option(answer, true)) : null}
      {props.children}
    </View>
  );
}

/** A request that is over: how it ended, what was chosen, and every version it went through. */
export function InboxClosedCard(props: {
  readonly item: ForkInboxQuestionItem;
  readonly bot: string;
  readonly nowMs: number;
  readonly onShowInChat: (itemId: string) => void;
}) {
  const { item, bot, nowMs } = props;
  const gt = useGT();
  const m = useMessages();
  const stamp = useInboxStamp(nowMs);
  const { ending } = forkInboxClosing(item, { bot, fromHistory: true, m });
  return (
    <InboxClosedAnswer item={item} bot={bot}>
      <View className="mt-2.5 border-t border-border px-4 pb-1.5 pt-2.5">
        <AppText textRole="footnote" className="font-t3-medium text-foreground-muted">
          {gt`History`}
        </AppText>
        <Versions item={item} bot={bot} nowMs={nowMs} />
        {ending ? <HistoryLine by={ending.by} at={stamp(ending.at)} text={ending.text} /> : null}
        {item.forkWork ? (
          <HistoryLine by={bot} at={stamp(item.forkWork.at)} text={item.forkWork.summary} />
        ) : null}
        {item.forkReopenedAs ? (
          <HistoryLine
            by={gt`You`}
            at={stamp(DateTime.formatIso(item.updatedAt))}
            text={gt`Took it back. It was asked again.`}
          />
        ) : null}
      </View>
      <View className="min-h-[60px] flex-row items-center justify-between border-t border-border bg-subtle px-2.5 py-2">
        <Pressable
          accessibilityRole="button"
          className="min-h-[44px] flex-row items-center gap-1.5 px-2.5 active:opacity-60"
          onPress={() => props.onShowInChat(item.id)}
        >
          <SymbolView
            name="arrow.up.right"
            size={13}
            weight="medium"
            tintColorClassName="accent-foreground-muted"
          />
          <AppText textRole="footnote" className="font-t3-medium text-foreground-muted">
            {gt`Show in chat`}
          </AppText>
        </Pressable>
        {item.forkWork ? (
          <InboxPill
            large
            label={gt`Open work`}
            onPress={() => props.onShowInChat(item.forkWork!.itemId)}
          />
        ) : null}
      </View>
    </InboxClosedAnswer>
  );
}
