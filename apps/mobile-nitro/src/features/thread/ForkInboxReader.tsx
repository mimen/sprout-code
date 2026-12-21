import { ForkPreparedAction } from "./ForkPreparedAction.tsx"; // fork: inbox
import { forkInboxLabel } from "@t3tools/client-runtime/state/thread-requests";
import { Icon } from "../../ui/Icon.tsx";
import { useAtomValue } from "@effect/atom-react";
import {
  forkBotItemDueMs,
  AuthOrchestrationOperateScope,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { msg } from "gt-i18n";
import { useMessages } from "../../i18n/messages.ts";
import { Text, View } from "nitro-ui-renderer";
import { forkInbox } from "../../state/forkInbox.ts";
import { useEnvironmentScope } from "../../state/server.ts";
import { ScrollPage } from "../../ui/ScrollPage.tsx";
import { useBottomInset } from "../../ui/bottomInsets.ts";
import { useSafeArea } from "../../ui/safeArea.ts";
import { useTheme } from "../../ui/theme.ts";
import { ServiceIcon as CommaServiceIcon } from "./CommaDraftCard.tsx";
import { AgentRequestCard } from "./AgentRequestCards.tsx";
import { useThreadContentInsets } from "./embedWidth.ts";
import { ForkInboxBar, type ForkReview } from "./ForkInboxBar.tsx";
import { ForkPriorDrafts } from "./ForkPriorDrafts.tsx";
import { ForkInboxSignIn } from "./ForkInboxSignIn.tsx";
import { TaskCard } from "./ForkTaskBar.tsx";
import { MessageMarkdown } from "./MessageMarkdown.tsx";
import { PendingUserInputCard } from "./RequestCards.tsx";

export function ForkRequestIcon({ review }: { review: ForkReview }) {
  const theme = useTheme();
  const { opened, request, task } = review;
  if (!opened) return null;
  if ("row" in opened && opened.row.item.type === "comma_draft")
    return <CommaServiceIcon platform={opened.row.item.platform} size={15} />;
  if (
    ("row" in opened && opened.row.item.type === "secret_request") ||
    request?.questions[0]?.forkSignInInstanceId
  )
    return <Icon name="key" color={theme.warningForeground} size={15} />;
  if ("wait" in opened || task?.entry.item.kind === "do" || request?.questions[0]?.forkTask)
    return <Icon name="checkmark.square" color={theme.closed} size={15} />;
  return (
    <Icon
      name="questionmark.bubble"
      color={theme.appearance === "dark" ? "#38bdf8" : "#0284c7"}
      size={15}
    />
  );
}

export function ForkInboxReader({
  review,
  threadTitle,
  threadRef,
  onStop,
}: {
  readonly review: ForkReview;
  readonly threadTitle?: string;
  readonly threadRef: ScopedThreadRef;
  readonly onStop: (() => void) | null;
}) {
  const theme = useTheme();
  const m = useMessages();
  const sides = useThreadContentInsets();
  const insets = useSafeArea("top");
  const bottomInset = useBottomInset();
  const canOperate = useEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope);
  const { opened, request, task } = review;
  const due = task?.entry.item.due;
  const date = due
    ? new Date(forkBotItemDueMs(due)).toLocaleString(undefined, {
        dateStyle: "medium",
        ...(due.includes("T") ? { timeStyle: "short" } : {}),
      })
    : undefined;
  const suffix = date ? " · " + m(msg`Due ${{ date }}`) : "";
  const { drafts, questions } = useAtomValue(forkInbox.inboxAtom);
  const row = opened && "row" in opened ? opened.row : null;
  const sameThread = (entry: { threadId: string; environmentId: string }) =>
    entry.environmentId === threadRef.environmentId && entry.threadId === threadRef.threadId;
  const question = request?.questions.length === 1 ? request.questions[0] : null;
  const label =
    opened && "wait" in opened
      ? opened.title
      : request
        ? forkInboxLabel(request)
        : row?.item.type === "comma_draft"
          ? row.item.recipientName.trim() || row.item.recipientAddress
          : row?.item.type === "secret_request"
            ? row.item.label
            : null;
  const topic = threadTitle !== undefined ? label?.trim().replace(/\s+/gu, " ") : null;
  const context =
    question?.forkContext ||
    (question && !task
      ? questions
          .find((q) => sameThread(q) && q.requestId === request?.requestId)
          ?.context.join("\n\n")
      : row?.item.type === "comma_draft"
        ? drafts.find((d) => sameThread(d) && d.turnItemId === row.item.id)?.context.join("\n\n")
        : null);
  const key = JSON.stringify([
    threadRef.environmentId,
    threadRef.threadId,
    opened?.requestId,
    question?.forkRevision,
  ]);
  const card = task ? (
    <TaskCard key={key} {...task} onStop={onStop} />
  ) : request ? (
    <PendingUserInputCard
      inline
      key={key}
      threadRef={threadRef}
      request={request}
      canOperate={canOperate}
      onStop={onStop}
      composerShowsStop={false}
    />
  ) : null;
  const footer = (
    <View
      layout={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        paddingLeft: sides.left + 12,
        paddingRight: sides.right + 12,
        paddingBottom: Math.max(bottomInset, 8),
        paddingTop: 4,
        gap: 4,
      }}
      style={{ background: theme.screen }}
    >
      <ForkInboxBar review={review} threadRef={threadRef} />
      {question && card}
    </View>
  );
  const body = (
    <ScrollPage
      key={key}
      gap={12}
      paddingTop={8}
      paddingBottom={16}
      bottomAccessory={footer}
      background={theme.screen}
      safeArea={!!review.close}
    >
      {!opened && (
        <Text fontSize={14} color={theme.secondary} layout={{ paddingHorizontal: 16 }}>
          {review.sleeping.length ||
          review.snoozedTasks.length ||
          review.snoozedDrafts.length ||
          review.global?.remoteWake.length
            ? m(msg({ context: "thread list section" })`Snoozed`)
            : review.global?.loading
              ? m(msg("Loading…"))
              : m(msg("No questions of this kind wait on you."))}
        </Text>
      )}
      <View layout={{ paddingHorizontal: 16, gap: 12 }}>
        {opened && "wait" in opened && (
          <Text fontSize={15} color={theme.foreground}>
            {opened.title}
          </Text>
        )}
        {question && request && (
          <>
            {!topic &&
            question.header.trim() &&
            question.header.trim() !== question.question.trim() &&
            !question.forkContext ? (
              <Text color={theme.secondary} fontSize={14}>
                {question.header}
              </Text>
            ) : null}
            <MessageMarkdown threadRef={threadRef} text={question.question + suffix} />
            <ForkPreparedAction
              threadRef={threadRef}
              requestId={request.requestId}
              question={question}
            />
            {question.forkSignInInstanceId && (
              <ForkInboxSignIn
                threadRef={threadRef}
                requestId={request.requestId}
                questionId={question.id}
                instanceId={question.forkSignInInstanceId}
              />
            )}
          </>
        )}
        {context ? <MessageMarkdown threadRef={threadRef} text={context} /> : null}
        {question?.options.map((option) =>
          option.preview ? (
            <View key={option.value ?? option.label} layout={{ gap: 6 }}>
              <Text fontSize={15} fontWeight="medium" color={theme.foreground}>
                {option.label}
              </Text>
              <MessageMarkdown threadRef={threadRef} text={option.preview} />
            </View>
          ) : null,
        )}
        {canOperate && request && question?.forkRevision && question.forkRevision > 1 ? (
          <ForkPriorDrafts threadRef={threadRef} request={request} />
        ) : null}
        {!question && card}
      </View>
      {row && <AgentRequestCard environmentId={threadRef.environmentId} projectedItem={row} />}
    </ScrollPage>
  );
  return (
    <>
      {topic && (
        <View
          layout={{
            paddingTop: insets.top + 4,
            paddingBottom: 6,
            paddingLeft: sides.left + 16,
            paddingRight: sides.right + 16,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
          }}
        >
          {threadTitle && (
            <>
              <Text
                fontSize={14}
                color={theme.secondary}
                numberOfLines={1}
                layout={{ maxWidth: Math.max(60, sides.contentWidth * 0.4) }}
              >
                {threadTitle}
              </Text>
              <Text fontSize={14} color={theme.tertiary}>
                /
              </Text>
            </>
          )}
          <ForkRequestIcon review={review} />
          <Text
            fontSize={14}
            fontWeight="medium"
            color={theme.foreground}
            numberOfLines={1}
            layout={{ flexShrink: 1 }}
          >
            {topic}
          </Text>
        </View>
      )}
      {body}
    </>
  );
}
