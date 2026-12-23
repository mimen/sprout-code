import type { ForkInboxBriefingRequest } from "@t3tools/client-runtime/state/fork-inbox-requests";
import { forkInboxClosing } from "@t3tools/client-runtime/state/fork-inbox-text";
import { snoozeWakeLabel } from "@t3tools/client-runtime/state/thread-settled";
import { useGT, useMessages } from "gt-react-native";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { View } from "react-native";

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
  readonly onAnswered: () => void;
  /** Where each one starts on the page. The first starts with the heading over it. */
  readonly onPlaces: (tops: ReadonlyMap<string, number>) => void;
}) {
  const { requests, onPlaces } = props;
  const gt = useGT();
  const section = useRef({ y: 0, height: 0 });
  const cards = useRef(new Map<string, number>());
  // A closed card is shorter. The page keeps its length, so nothing moves down to under the Undo.
  const [held, setHeld] = useState(0);
  if (requests.length === 0) return null;
  const report = () => {
    const { y } = section.current;
    onPlaces(
      new Map(
        requests.flatMap(({ id }, index) => {
          const card = cards.current.get(id);
          return card === undefined ? [] : [[id, index === 0 ? y : y + card] as const];
        }),
      ),
    );
  };
  return (
    <View
      className="gap-5 pt-5"
      style={{ minHeight: held }}
      onLayout={({ nativeEvent: { layout } }) => {
        section.current = layout;
        report();
      }}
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
          onLayout={({ nativeEvent: { layout } }) => {
            cards.current.set(request.id, layout.y);
            report();
          }}
        >
          {request.state === "open" ? (
            <OpenCard
              request={request}
              nowMs={props.nowMs}
              attached={request.id === props.replyTo}
              onReply={() => props.onReply(request.id)}
              onClosed={() => {
                setHeld(section.current.height);
                props.onAnswered();
              }}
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
  readonly onFocusChange: (focused: boolean) => void;
}) {
  const { editorRef } = props;
  const { entry, item, detail, current } = props.request;
  const question = useInboxQuestion({ entry, item, detail, current, onClosed: props.onClear });
  const { draftKey, thread } = question;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- the native editor can take the focus only once it is on screen
  useEffect(() => editorRef.current?.focus(), [editorRef]);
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
