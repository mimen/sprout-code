import type { ThreadFeedActivity } from "@t3tools/client-runtime/work-log/thread-feed";
import type { getQuestionAnswerHistory } from "@t3tools/client-runtime/work-log/user-input";
import { msg } from "gt-i18n";
import { Text, View } from "nitro-ui-renderer";
import { useState, type ReactNode } from "react";
import { useMessages } from "../../i18n/messages.ts";
import { Icon } from "../../ui/Icon.tsx";
import { Pressable } from "../../ui/Pressable.tsx";
import { useTheme } from "../../ui/theme.ts";

const line = { flexDirection: "row", alignItems: "center", minHeight: 32, gap: 6 } as const;
type Jump = (id: string) => void;

export function ForkQuestionLead({
  question,
  preview,
  answered,
  expanded,
}: {
  question: string;
  preview: string | null | undefined;
  /** Otherwise the preview says how it closed, such as dismissed. */
  answered: boolean;
  expanded: boolean;
}) {
  const theme = useTheme();
  const row = { flexDirection: "row", alignItems: "flex-start", gap: 6 } as const;
  return (
    <View layout={{ flex: 1, gap: 4, paddingTop: 4, paddingBottom: 4 }}>
      <View layout={row}>
        <View layout={{ width: 20, paddingTop: 2 }}>
          <Icon name="questionmark.bubble" size={15} color={theme.input} />
        </View>
        <Text
          fontSize={16}
          fontWeight="medium"
          color={theme.foreground}
          layout={{ flex: 1 }}
          {...(!expanded ? { numberOfLines: 1 } : {})}
        >
          {question}
        </Text>
      </View>
      {!expanded && preview ? (
        <View layout={row}>
          <View layout={{ width: 20, paddingTop: 2 }}>
            <Icon
              name={answered ? "checkmark.circle" : "slash.circle"}
              size={15}
              color={answered ? theme.online : theme.iconSubtle}
            />
          </View>
          <Text
            fontSize={answered ? 16 : 14}
            color={answered ? theme.foreground : theme.muted}
            layout={{ flex: 1 }}
            numberOfLines={1}
          >
            {preview}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

export function ForkDecisionLink({
  link,
  jump,
}: {
  link: NonNullable<ThreadFeedActivity["forkLink"]>;
  jump: Jump;
}) {
  const theme = useTheme();
  return (
    <Pressable onPress={() => jump(link.target)} layout={line}>
      <Icon name="arrow.up" size={13} color={theme.iconSubtle} />
      <Text color={theme.muted} fontSize={14} numberOfLines={1} layout={{ flexShrink: 1 }}>
        {link.topic}
      </Text>
    </Pressable>
  );
}

export function ForkDecisionBody({
  row,
  jump,
  entries,
  children,
}: {
  row: ThreadFeedActivity;
  jump: Jump;
  entries: ReturnType<typeof getQuestionAnswerHistory>["entries"];
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const theme = useTheme();
  const m = useMessages();
  const { item, visibility, sourceThreadId } = row.projectedItem;
  if (item.type !== "user_input_request") return null;
  const answer = item.questionAnswer?.requestId === item.requestId;
  const text = entries
    .map((entry) => entry.text)
    .filter(Boolean)
    .join("\n");
  const work = answer ? item.forkWork : undefined;
  const target = row.forkLink?.target;
  const response = (
    <>
      <View layout={{ width: 20 }}>
        <Icon name="checkmark.circle" size={14} color={theme.online} />
      </View>
      <Text fontSize={16} color={theme.foreground} layout={{ flexShrink: 1 }}>
        {text || m(msg("Answered"))}
      </Text>
    </>
  );
  return (
    <View layout={{ gap: 4, paddingBottom: 4 }}>
      {answer ? (
        target ? (
          <Pressable onPress={() => jump(target)} layout={line}>
            {response}
            <Icon name="arrow.down" size={12} color={theme.iconSubtle} />
          </Pressable>
        ) : (
          <View layout={line}>{response}</View>
        )
      ) : item.title ? (
        <Text fontSize={14} color={theme.muted} layout={{ marginLeft: 26 }}>
          {item.title}
        </Text>
      ) : null}
      {entries.flatMap((entry) =>
        entry.attachments.map((file) => (
          <Text key={file.id} color={theme.foreground} fontSize={14} layout={{ marginLeft: 26 }}>
            {file.name}
          </Text>
        )),
      )}
      {work ? (
        visibility === "local" && item.threadId === sourceThreadId ? (
          <Pressable onPress={() => jump(work.itemId)} layout={line}>
            <View layout={{ width: 20 }}>
              <Icon name="arrow.down" size={13} color={theme.iconSubtle} />
            </View>
            <Text color={theme.muted} fontSize={14} layout={{ flexShrink: 1 }}>
              {work.summary}
            </Text>
          </Pressable>
        ) : (
          <Text color={theme.muted} fontSize={14} layout={{ marginLeft: 26 }}>
            {work.summary}
          </Text>
        )
      ) : null}
      <View layout={{ marginLeft: 26 }}>
        <Pressable onPress={() => setOpen(!open)} layout={line}>
          <Text fontSize={14} color={theme.muted}>
            {m(msg("Details"))}
          </Text>
          <Icon name={open ? "chevron.up" : "chevron.down"} size={10} color={theme.iconSubtle} />
        </Pressable>
        {open ? children : null}
      </View>
    </View>
  );
}
