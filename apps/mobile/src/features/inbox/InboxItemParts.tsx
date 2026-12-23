import { useAtomValue } from "@effect/atom-react";
import {
  forkInboxClosing,
  type ForkInboxQuestionItem,
  forkInboxStamp,
  forkInboxVersions,
} from "@t3tools/client-runtime/state/fork-inbox-text";
import {
  type ForkInboxEntry,
  forkInboxVersionId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { recommendedOption } from "@t3tools/client-runtime/work-log/thread-feed";
import * as DateTime from "effect/DateTime";
import { useGT, useLocale, useMessages } from "gt-react-native";
import { type ReactNode, useState } from "react";
import { Pressable, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import { inboxSession } from "../../state/fork-inbox-list";
import { QUESTION_CARD } from "../threads/ForkQuestionCard";
import { useInboxTime } from "./InboxFacts";
import { InboxPill } from "./InboxRow";

export function InboxItemError({ entry }: { readonly entry: ForkInboxEntry }) {
  const error = useAtomValue(inboxSession.stateAtom, (state) =>
    state.errors.get(forkInboxVersionId(entry)),
  );
  return error ? (
    <AppText accessibilityRole="alert" textRole="footnote" className="text-danger-foreground">
      {error}
    </AppText>
  ) : null;
}

function useStamp(nowMs: number) {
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
  const stamp = useStamp(props.nowMs);
  return forkInboxVersions(props.item, useMessages()).map(({ id, at, text }) => (
    <HistoryLine key={id} by={props.bot} at={at ? stamp(at) : ""} text={text} />
  ));
}

function Fold(props: { readonly label: string; readonly children: ReactNode }) {
  const [open, setOpen] = useState(false);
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
          {props.label}
        </AppText>
      </Pressable>
      {open ? props.children : null}
    </View>
  );
}

/** The wordings a request had before this one. */
export function InboxEarlierVersions(props: {
  readonly item: ForkInboxQuestionItem;
  readonly bot: string;
  readonly nowMs: number;
}) {
  const gt = useGT();
  if (!props.item.forkPriorQuestions?.length) return null;
  return (
    <Fold label={gt`Earlier versions`}>
      <Versions {...props} />
    </Fold>
  );
}

/** What a bot offered to pick from, where the page has its own way to do it. */
export function InboxUnseenOptions(props: {
  readonly bot: string;
  readonly options: ForkInboxQuestionItem["questions"][number]["options"];
}) {
  const gt = useGT();
  if (props.options.length === 0) return null;
  return (
    <Fold label={gt`Options from ${{ bot: props.bot }}`}>
      {props.options.map((option) => (
        <View key={option.label} className="pb-2">
          <AppText selectable textRole="footnote">
            {option.label}
          </AppText>
          <AppText selectable textRole="footnote" className="text-foreground-muted">
            {option.description}
          </AppText>
        </View>
      ))}
    </Fold>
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
  const stamp = useStamp(nowMs);
  const question = item.questions[0];
  const { chosen, typed, ending } = forkInboxClosing(item, { bot, fromHistory: true, m });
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
    <View className={QUESTION_CARD}>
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
    </View>
  );
}
