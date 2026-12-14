import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import {
  isPendingUserInputOptionSelected,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { msg } from "gt-i18n";
import { useLayoutEffect, useRef } from "react";
import {
  ScrollView,
  ScrollViewContent,
  Text,
  TextInput,
  type TextInputRef,
  View,
} from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { MessageMarkdown } from "./MessageMarkdown.tsx";
import { selectUserInputOption, setUserInputCustomAnswer } from "../../state/threadRequests.ts";
import { Button } from "../../ui/Button.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { useTheme } from "../../ui/theme.ts";
import { useScreenSize } from "./embedWidth.ts";

export function ForkAnswerTray(props: {
  readonly taskReply: ((text: string, done: boolean) => void) | undefined;
  readonly threadRef: ScopedThreadRef;
  readonly request: ThreadPendingUserInput;
  readonly draft: PendingUserInputDraftAnswer | undefined;
  readonly disabled: boolean;
  readonly onSend: (() => void) | null;
  readonly actions: React.ReactNode;
  readonly stop: React.ReactNode;
  readonly children: React.ReactNode;
}) {
  const theme = useTheme();
  const m = useMessages();
  const { height } = useScreenSize();
  const input = useRef<TextInputRef>(null);
  const text = props.draft?.customAnswer ?? "";
  const displayed = useRef(text);
  // Nitro only reads defaultValue at mount. Mirror explicit restores and option taps.
  useLayoutEffect(() => {
    if (displayed.current === text) return;
    displayed.current = text;
    input.current?.setText(text);
  }, [text]);
  const q = props.request.questions[0];
  if (!q) return null;
  if (q.forkSignInInstanceId)
    return (
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
        {props.actions}
        <View layout={{ flex: 1 }} />
        {props.stop}
      </View>
    );
  return (
    <View layout={{ gap: 4 }}>
      {q.options.length > 0 && (
        <ScrollView
          isNestedScrollingEnabled
          contentInsetAdjustmentBehavior="never"
          layout={{ flex: undefined, maxHeight: Math.max(64, Math.min(200, height * 0.23)) }}
        >
          <ScrollViewContent>{props.children}</ScrollViewContent>
        </ScrollView>
      )}
      <View layout={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
        {props.actions}
        {q.allowCustomAnswer !== false ? (
          <TextInput
            multiline
            ref={input}
            defaultValue={text}
            placeholder={
              props.taskReply ? m(msg("Reply to agent")) : m(msg("Or type a custom answer"))
            }
            onBeforeTextChange={(edit) => (props.disabled ? edit.text : edit.proposedText)}
            onTextChanged={(change) => {
              displayed.current = change.text;
              setUserInputCustomAnswer(props.threadRef, props.request, q, change.text);
            }}
            layout={{
              flex: 1,
              minHeight: 44,
              maxHeight: 100,
              height: undefined,
              paddingHorizontal: 12,
              paddingVertical: 10,
            }}
            style={{ background: theme.inputBackground, cornerRadius: 22 }}
          />
        ) : (
          <View layout={{ flex: 1 }} />
        )}
        {!props.taskReply && (
          <View
            layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
            style={{ background: props.onSend ? theme.primary : theme.subtle, cornerRadius: 22 }}
          >
            <Icon
              name="arrow.up"
              size={18}
              color={props.onSend ? theme.primaryForeground : theme.iconMuted}
            />
            {props.onSend && (
              <MenuOverlay
                items={[]}
                accessibilityTitle={m(msg("Submit answers"))}
                onPress={props.onSend}
                onSelect={() => {}}
              />
            )}
          </View>
        )}
        {props.stop}
      </View>
      {props.taskReply &&
        (!text.trim() ? (
          <Button
            fullWidth
            label={m(msg("Done"))}
            tone="primary"
            disabled={props.disabled}
            onPress={() => props.taskReply?.(text, true)}
          />
        ) : (
          <View
            layout={{ flexDirection: "row", alignItems: "center", minHeight: 48 }}
            style={{
              background: theme.primary,
              cornerRadius: 24,
              opacity: props.disabled ? 0.5 : 1,
            }}
          >
            <View
              layout={{
                flex: 1,
                minHeight: 48,
                alignItems: "center",
                justifyContent: "center",
                paddingHorizontal: 16,
              }}
            >
              <Text
                fontSize={16}
                fontWeight="medium"
                color={theme.primaryForeground}
                textAlign="center"
              >
                {m(msg("Reply"))}
              </Text>
              {!props.disabled && (
                <MenuOverlay
                  items={[]}
                  accessibilityTitle={m(msg("Reply"))}
                  onPress={() => props.taskReply?.(text, false)}
                  onSelect={() => {}}
                />
              )}
            </View>
            <View
              layout={{ height: 24, width: 1 }}
              style={{ background: theme.primaryForeground, opacity: 0.3 }}
            />
            <View
              layout={{
                width: 80,
                minHeight: 48,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "center",
                gap: 4,
              }}
            >
              <Icon name="plus" size={13} color={theme.primaryForeground} />
              <Icon name="checkmark" size={17} color={theme.primaryForeground} />
              {!props.disabled && (
                <MenuOverlay
                  items={[]}
                  accessibilityTitle={m(msg("Reply & mark done"))}
                  onPress={() => props.taskReply?.(text, true)}
                  onSelect={() => {}}
                />
              )}
            </View>
          </View>
        ))}
    </View>
  );
}

export function ForkOptions({
  compact,
  question,
  draft,
  disabled,
  threadRef,
  request,
}: {
  readonly compact?: boolean;
  readonly question: ThreadPendingUserInput["questions"][number];
  readonly draft: PendingUserInputDraftAnswer | undefined;
  readonly disabled: boolean;
  readonly threadRef: ScopedThreadRef;
  readonly request: ThreadPendingUserInput;
}) {
  const theme = useTheme();
  const m = useMessages();
  const hint = question.multiSelect ? m(msg("Select all that apply")) : null;
  return (
    <>
      {hint ? (
        <Text fontSize={14} color={theme.secondary}>
          {hint}
        </Text>
      ) : null}
      {question.options.map((option) => {
        const value = option.value ?? option.label.trim();
        const selected = isPendingUserInputOptionSelected(question, draft, value);
        const description = option.description !== option.label ? option.description : undefined;
        const title = [option.label, description].filter(Boolean).join(", ");
        const selection = selected
          ? m(msg`${{ title }} (selected)`)
          : m(msg`${{ title }} (not selected)`);
        return (
          <View key={value}>
            <View
              layout={{
                flexDirection: "row",
                alignItems: "center",
                minHeight: 44,
                gap: 12,
                paddingHorizontal: 4,
                paddingVertical: 5,
              }}
              style={{ opacity: disabled ? 0.45 : 1 }}
            >
              <View layout={{ flex: 1, gap: 2 }}>
                <Text fontSize={16} color={theme.foreground} numberOfLines={0}>
                  {option.label}
                </Text>
                {description ? (
                  <Text fontSize={14} lineHeight={20} color={theme.secondary} numberOfLines={0}>
                    {description}
                  </Text>
                ) : null}
              </View>
              <View layout={{ width: 24, alignItems: "center" }}>
                {selected ? <Icon name="checkmark" size={18} color={theme.primaryText} /> : null}
              </View>
              {disabled ? null : (
                <MenuOverlay
                  items={[]}
                  onSelect={() => {}}
                  accessibilityTitle={hint ? [selection, hint].join(". ") : selection}
                  onPress={() => selectUserInputOption(threadRef, request, question, value)}
                />
              )}
            </View>
            {!compact && option.preview ? (
              <View layout={{ paddingLeft: 16, paddingRight: 16, paddingBottom: 12 }}>
                <MessageMarkdown threadRef={threadRef} text={option.preview} />
              </View>
            ) : null}
          </View>
        );
      })}
    </>
  );
}
