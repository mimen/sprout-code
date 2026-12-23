import type { ForkInboxBriefingRequest } from "@t3tools/client-runtime/state/fork-inbox-requests";
import { forkInboxClosing } from "@t3tools/client-runtime/state/fork-inbox-text";
import { snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import { useGT, useMessages } from "gt-react-native";
import { type ReactNode, useEffect, useEffectEvent } from "react";
import { Keyboard, View } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { AppActivityIndicator } from "../../components/ui/AppActivityIndicator";
import { AppText } from "../../components/ui/AppText";
import { ForkPriorAnswers } from "../threads/ForkPriorAnswers";
import {
  QuestionContext,
  QuestionMarkdown,
  ReplyButton,
  UnsentAnswer,
} from "../threads/ForkQuestionCard";
import { ForkReplyTarget } from "../threads/ForkReplyComposer";
import { InboxDue, InboxFactLine } from "./InboxFacts";
import { InboxClosedAnswer, InboxItemError } from "./InboxItemParts";
import { InboxAnswerRow, InboxQuestionCard, useInboxPictures } from "./InboxQuestionCard";
import { type InboxEditorRef, InboxReplyBox } from "./InboxReplyBox";
import { useInboxQuestion } from "./useInboxQuestion";
import type { ReportPlaces } from "./useReportPlaces";

type OpenRequest = Extract<ForkInboxBriefingRequest, { state: "open" }>;
type ClosedRequest = Extract<ForkInboxBriefingRequest, { state: "closed" }>;

/** The questions a report leads to, under its page. */
export function InboxReportRequests(props: {
  readonly requests: readonly ForkInboxBriefingRequest[];
  readonly bot: string;
  readonly nowMs: number;
  /** The question the reply box is pointed at. */
  readonly replyTo: string | null;
  readonly onReply: (id: string) => void;
  /** One was answered from its card. */
  readonly onAnswered: (id: string) => void;
  readonly places: ReportPlaces;
}) {
  const { requests, places } = props;
  const gt = useGT();
  if (requests.length === 0) return null;
  return (
    <View
      className="gap-5 pt-5"
      style={{ minHeight: places.held }}
      onLayout={({ nativeEvent }) => places.onSection(nativeEvent.layout)}
    >
      <AppText
        accessibilityRole="header"
        textRole="footnote"
        className="-mb-2.5 px-1 font-t3-medium text-foreground-muted"
      >
        {gt`Requests`}
      </AppText>
      {requests.map((request) => (
        <View
          key={request.id}
          onLayout={({ nativeEvent }) => places.onCard(request.id, nativeEvent.layout)}
        >
          {request.state === "open" ? (
            <OpenCard
              request={request}
              nowMs={props.nowMs}
              attached={request.id === props.replyTo}
              onReply={() => props.onReply(request.id)}
              onClosed={() => props.onAnswered(request.id)}
            />
          ) : request.state === "closed" ? (
            <ClosedCard request={request} bot={props.bot} nowMs={props.nowMs} />
          ) : request.state === "failed" ? (
            <AppText className="px-1 text-foreground-muted">
              {gt`Could not load this request.`}
            </AppText>
          ) : (
            <AppActivityIndicator className="my-12" colorClassName="accent-icon" />
          )}
        </View>
      ))}
    </View>
  );
}

function Titled(props: {
  readonly title: string;
  readonly end?: ReactNode;
  readonly facts?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <>
      <View className="gap-0.5 px-1 pb-2">
        <View className="flex-row flex-wrap items-center justify-between gap-x-3">
          <AppText accessibilityRole="header" textRole="body" className="font-t3-medium">
            {props.title}
          </AppText>
          {props.end}
        </View>
        {props.facts}
      </View>
      {props.children}
    </>
  );
}

function OpenCard(props: {
  readonly request: OpenRequest;
  readonly nowMs: number;
  readonly attached: boolean;
  readonly onReply: () => void;
  readonly onClosed: () => void;
}) {
  const { attached, nowMs } = props;
  const { entry, item, detail, current } = props.request;
  const question = useInboxQuestion({ entry, item, detail, current, onClosed: props.onClosed });
  const images = useInboxPictures(question);
  const { single, request, answerable, place } = question;
  if (!single) return null;
  const due = single.forkReportDue;
  return (
    <Titled
      title={entry.title}
      end={
        <View className="flex-row items-center gap-3">
          {entry.snoozedUntil ? <Snoozed until={entry.snoozedUntil} nowMs={nowMs} /> : null}
          {due ? <InboxDue due={due} nowMs={nowMs} /> : null}
        </View>
      }
      facts={<InboxFactLine dated due={due} facts={single.forkFacts} nowMs={nowMs} />}
    >
      <InboxItemError entry={entry} />
      <InboxQuestionCard question={question} asked={single} images={images}>
        <View className="px-4">
          {single.forkContext ? (
            <QuestionContext>
              <QuestionMarkdown value={single.forkContext} {...place} />
            </QuestionContext>
          ) : null}
          {(single.forkRevision ?? 0) > 1 ? (
            <ForkPriorAnswers
              disabled={!answerable}
              environmentId={place.environmentId}
              threadId={place.threadId}
              request={request}
            />
          ) : null}
        </View>
        <InboxAnswerRow question={question}>
          {question.draftKey ? (
            <ReplyButton
              topic={entry.title}
              attached={attached}
              disabled={!answerable}
              onPress={props.onReply}
            />
          ) : null}
          <UnsentAnswer
            text={attached ? "" : question.typed}
            files={attached ? 0 : question.files}
          />
        </InboxAnswerRow>
      </InboxQuestionCard>
      {images.viewer}
    </Titled>
  );
}

function Snoozed(props: { readonly until: string; readonly nowMs: number }) {
  const gt = useGT();
  const m = useMessages();
  const now = new Date(props.nowMs).toISOString();
  return (
    <View className="flex-row items-center gap-1">
      <SymbolView
        name="clock"
        size={12}
        weight="medium"
        tintColorClassName="accent-foreground-muted"
      />
      <AppText textRole="footnote" className="tabular-nums text-foreground-muted">
        {gt`Snoozed ${{ time: snoozeWakeLabel(props.until, { now }, m) }}`}
      </AppText>
    </View>
  );
}

/** How it ended is beside its title, unless the choice marked in the card already says it. */
function ClosedCard(props: {
  readonly request: ClosedRequest;
  readonly bot: string;
  readonly nowMs: number;
}) {
  const { bot, nowMs } = props;
  const { entry, item } = props.request;
  const m = useMessages();
  const due = item.questions[0]?.forkReportDue;
  const { ending } = forkInboxClosing(item, { bot, fromHistory: false, m });
  return (
    <Titled
      title={entry.title}
      end={
        item.forkExpired && due ? (
          <InboxDue due={due} nowMs={nowMs} expired />
        ) : item.status !== "completed" && ending ? (
          <AppText textRole="footnote" className="text-foreground-muted">
            {ending.text}
          </AppText>
        ) : null
      }
    >
      <InboxClosedAnswer item={item} bot={bot} />
    </Titled>
  );
}

/** The report's reply box while it is pointed at one of its questions: it answers that one. */
export function InboxRequestReply(props: {
  readonly request: OpenRequest;
  readonly bot: string;
  readonly editorRef: InboxEditorRef;
  readonly onShow: () => void;
  /** Points the box back at the report. */
  readonly onClear: () => void;
  readonly onAnswered: () => void;
  readonly onFocusChange: (focused: boolean) => void;
}) {
  const { editorRef } = props;
  const { entry, item, detail, current } = props.request;
  const question = useInboxQuestion({ entry, item, detail, current, onClosed: props.onAnswered });
  const { draftKey, thread } = question;
  const show = useEffectEvent(props.onShow);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the native editor can take the focus only once it is on screen, and the keyboard then covers the question
  useEffect(() => {
    const shown = Keyboard.addListener("keyboardDidShow", () => show());
    const frame = requestAnimationFrame(() => {
      editorRef.current?.focus();
      if (Keyboard.isVisible()) show();
    });
    return () => {
      cancelAnimationFrame(frame);
      shown.remove();
    };
  }, [editorRef]);
  if (!draftKey || !thread) return null;
  return (
    <InboxReplyBox
      thread={thread}
      bot={props.bot}
      draftKey={draftKey}
      ready={(question.typed !== "" || question.files > 0) && !question.blocked}
      disabled={!question.answerable}
      onHeightChange={() => {}}
      onFocusChange={props.onFocusChange}
      editorRef={editorRef}
      target={<ForkReplyTarget topic={entry.title} onShow={props.onShow} onClear={props.onClear} />}
      onSend={question.submit}
    />
  );
}
