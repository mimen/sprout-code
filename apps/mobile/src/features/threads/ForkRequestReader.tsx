import { ForkPreparedAction } from "./ForkPreparedAction"; // fork: inbox
import { forkBotItemDueMs } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { useAtomValue } from "@effect/atom-react";
import { forkInbox } from "../../state/fork-inbox";
import { ScrollView, View } from "react-native";
import { markdownProseDirection } from "@t3tools/shared/textDirection";
import { QuestionText, type PendingUserInputCardProps } from "./PendingUserInputCard";
import { ForkPriorAnswers } from "./ForkPriorAnswers";
import { ForkInboxSignIn } from "./ForkInboxSignIn";
import { AppText } from "../../components/ui/AppText";

export function ForkRequestReader({
  pendingUserInput: request,
  environmentId,
  threadId,
  workspaceRoot,
  maxWidth,
  responding,
  due,
}: Pick<
  PendingUserInputCardProps,
  "pendingUserInput" | "environmentId" | "threadId" | "workspaceRoot"
> & {
  readonly due?: string | undefined;
  readonly maxWidth?: number | undefined;
  readonly responding?: boolean | undefined;
}) {
  const gt = useGT();
  const date = due
    ? new Date(forkBotItemDueMs(due)).toLocaleString(undefined, {
        dateStyle: "medium",
        ...(due.includes("T") ? { timeStyle: "short" } : {}),
      })
    : undefined;
  const suffix = date ? " · " + gt`Due ${{ date }}` : "";
  const { questions } = useAtomValue(forkInbox.inboxAtom);
  const context = questions.find(
    (q) =>
      q.threadId === threadId &&
      q.environmentId === environmentId &&
      q.requestId === request.requestId,
  )?.context;
  const renderText = (markdown: string) => (
    <QuestionText
      markdown={markdown}
      environmentId={environmentId}
      threadId={threadId}
      workspaceRoot={workspaceRoot}
      setDirection={markdownProseDirection(markdown)}
      preserveSoftBreaks
    />
  );
  return (
    <ScrollView
      key={request.requestId + ":" + request.questions[0]?.forkRevision}
      className="min-h-0 flex-1"
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="grow items-center justify-end"
    >
      <View className="w-full gap-4 px-5 py-3" style={{ maxWidth }}>
        {!request.questions.some((q) => q.forkContext) && context?.length
          ? renderText(context.join("\n\n"))
          : null}
        {request.questions.map((q) => (
          <View key={q.id} className="gap-3">
            {request.requestId.startsWith("fork:wait:") ? (
              <AppText textRole="body">{q.question}</AppText>
            ) : (
              renderText(q.question + suffix)
            )}
            {q.forkContext && renderText(q.forkContext)}
            <ForkPreparedAction
              threadRef={{ environmentId, threadId }}
              requestId={request.requestId}
              question={q}
            />
            {q.forkSignInInstanceId && (
              <ForkInboxSignIn
                threadRef={{ environmentId, threadId }}
                requestId={request.requestId}
                questionId={q.id}
                instanceId={q.forkSignInInstanceId}
              />
            )}
            {q.options.map((option) => {
              const description =
                option.description !== option.label ? option.description : undefined;
              if (!description && !option.preview) return null;
              return (
                <View key={option.value ?? option.label} className="gap-1">
                  <AppText textRole="body" className="font-t3-medium">
                    {option.label}
                  </AppText>
                  {description && renderText(description)}
                  {option.preview && renderText(option.preview)}
                </View>
              );
            })}
          </View>
        ))}
        {request.questions.length === 1 && (request.questions[0]?.forkRevision ?? 0) > 1 && (
          <ForkPriorAnswers
            disabled={!!responding}
            environmentId={environmentId}
            threadId={threadId}
            request={request}
          />
        )}
      </View>
    </ScrollView>
  );
}
