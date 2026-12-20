import type { ThreadPendingUserInput } from "@t3tools/client-runtime/state/thread-requests";
import {
  isPendingUserInputOptionSelected,
  type PendingUserInputDraftAnswer,
} from "@t3tools/client-runtime/state/pending-user-input";
import { PROVIDER_SEND_TURN_MAX_INPUT_CHARS, type ScopedThreadRef } from "@t3tools/contracts";
import { msg } from "gt-i18n";
import { useLayoutEffect, useRef, useState } from "react";
import { ScrollView, ScrollViewContent, Text, View } from "nitro-ui-renderer";
import { useMessages } from "../../i18n/messages.ts";
import { MessageMarkdown } from "./MessageMarkdown.tsx";
import { selectUserInputOption, setUserInputCustomAnswer } from "../../state/threadRequests.ts";
import { useAtomValue } from "@effect/atom-react";
import { ComposerEditor, type ComposerEditorHandle } from "../../ui/ComposerEditor.tsx";
import { useAppearanceTypography } from "../../ui/fonts.ts";
import { preferencesAtom } from "../../state/preferences.ts";
import { serverEnvironment } from "../../state/server.ts";
import {
  answerFiles,
  inboxAnswers,
  supportsAnswerFiles,
  type ReportedTask,
} from "../../state/forkAnswerFiles.ts";
import {
  addPastedImages,
  attachmentSendBlockReason,
  pickDraftAttachments,
  previewDraftAttachments,
  removeDraftAttachment,
  useAttachmentUploadStatuses,
  useDraftAttachments,
} from "../../state/composerAttachments.ts";
import { AttachButton, AttachmentStrip } from "./AttachmentStrip.tsx";
import { ForkRequestActions } from "./ForkQuestionSnooze.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { MenuOverlay } from "../../ui/MenuButton.tsx";
import { useTheme } from "../../ui/theme.ts";
import { useScreenSize } from "./embedWidth.ts";

export function ForkAnswerTray(props: {
  readonly task: ReportedTask | undefined;
  readonly threadRef: ScopedThreadRef;
  readonly request: ThreadPendingUserInput;
  readonly draft: PendingUserInputDraftAnswer | undefined;
  readonly disabled: boolean;
  readonly stop: React.ReactNode;
}) {
  const { threadRef, request, task, draft, disabled } = props;
  const { environmentId } = threadRef;
  const theme = useTheme();
  const m = useMessages();
  const { height } = useScreenSize();
  const { uiFonts } = useAppearanceTypography();
  const enterBehavior = useAtomValue(preferencesAtom, (prefs) => prefs.composerEnterBehavior);
  const capabilities = useAtomValue(serverEnvironment.configValueAtom(environmentId))?.environment
    .capabilities;
  const input = useRef<ComposerEditorHandle | null>(null);
  const [contentHeight, setContentHeight] = useState(23);
  const [error, setError] = useState<string | null>(null);
  const text = draft?.customAnswer ?? "";
  const displayed = useRef(text);
  // Option taps and explicit restores also change the native editor's document.
  useLayoutEffect(() => {
    if (displayed.current === text) return;
    displayed.current = text;
    input.current?.setDocument(
      { text, selectionStart: text.length, selectionEnd: text.length },
      [],
    );
  }, [text]);

  const q = request.questions[0]!;
  const files = answerFiles(threadRef, request, task);
  const { key } = files;
  const attachments = useDraftAttachments(key);
  const supportsAttachments = supportsAnswerFiles(capabilities, request, task);
  const blocked =
    attachmentSendBlockReason(environmentId, attachments, useAttachmentUploadStatuses(), m) ??
    (attachments.length && !supportsAttachments
      ? m(msg("This server does not support file attachments."))
      : null);
  const problem = blocked ?? error;
  const hasReply = !!text.trim() || attachments.length > 0;
  const isTask = q.forkTask || task?.entry.item.kind === "do";
  const send = (action: "reply" | "done" | "dismiss") => {
    if (disabled || (blocked && action !== "dismiss")) return;
    setError(null);
    void files.send(draft, attachments, action).then(
      (result) => setError(result ?? null),
      () => setError(m(msg("Could not send the answer"))),
    );
  };
  const actions = (
    <ForkRequestActions
      threadRef={threadRef}
      request={request}
      disabled={disabled}
      task={task && { snooze: task.snooze, dismiss: () => send("dismiss") }}
    />
  );
  if (q.forkSignInInstanceId)
    return (
      <View layout={{ flexDirection: "row", alignItems: "center" }}>
        {actions}
        <View layout={{ flex: 1 }} />
        {props.stop}
      </View>
    );
  const canSend =
    !disabled &&
    !blocked &&
    inboxAnswers(q, draft, attachments.length, false) !== null &&
    (!isTask || hasReply);
  const submit = isTask ? m(msg("Reply")) : m(msg("Submit answers"));
  const done = hasReply ? m(msg("Reply & mark done")) : m(msg("Done"));
  const button = (
    name: "arrow.up" | "checkmark",
    label: string,
    enabled: boolean,
    action: "reply" | "done",
  ) => (
    <View
      layout={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}
      style={{ background: enabled ? theme.primary : theme.subtle, cornerRadius: 22 }}
    >
      <Icon name={name} size={18} color={enabled ? theme.primaryForeground : theme.iconMuted} />
      {enabled && (
        <MenuOverlay
          items={[]}
          accessibilityTitle={label}
          onSelect={() => {}}
          onPress={() => send(action)}
        />
      )}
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
          <ScrollViewContent>
            <ForkOptions
              compact
              request={request}
              threadRef={threadRef}
              question={q}
              draft={draft}
              disabled={disabled}
            />
          </ScrollViewContent>
        </ScrollView>
      )}
      <AttachmentStrip
        environmentId={environmentId}
        attachments={attachments}
        queued={[]}
        enabled={!disabled}
        onRemove={(id) => {
          setError(null);
          removeDraftAttachment(key, environmentId, id);
        }}
        onPreview={(id) => previewDraftAttachments(attachments, id)}
        onRemoveQueued={() => {}}
        onPreviewQueued={() => {}}
      />
      {problem ? (
        <Text fontSize={14} color={theme.danger}>
          {problem}
        </Text>
      ) : null}
      <View layout={{ flexDirection: "row", alignItems: "flex-end", gap: 2 }}>
        {actions}
        {q.allowCustomAnswer !== false ? (
          <View
            layout={{
              flexDirection: "row",
              alignItems: "flex-end",
              flex: 1,
              paddingRight: 10,
              paddingLeft: supportsAttachments ? 0 : 12,
            }}
            style={{ background: theme.inputBackground, cornerRadius: 22 }}
          >
            {supportsAttachments && (
              <AttachButton
                size={44}
                enabled={!disabled}
                supportsFiles={!!capabilities?.fileAttachments}
                onPick={(source) =>
                  void files.pick(() =>
                    pickDraftAttachments({
                      key,
                      environmentId,
                      source,
                      readExistingCount: () => 0,
                    }),
                  )
                }
              />
            )}
            <ComposerEditor
              layout={{ flex: 1, height: Math.min(100, Math.max(44, contentHeight + 21)) }}
              placeholder={isTask ? m(msg("Reply to agent")) : m(msg("Or type a custom answer"))}
              textColor={theme.foreground}
              placeholderColor={theme.secondary}
              fontSize={16}
              font={uiFonts.regular}
              lineHeight={23}
              contentInsetVertical={10.5}
              editable={!disabled}
              scrollEnabled={contentHeight + 21 > 100}
              enterBehavior={enterBehavior}
              submitTitle={submit}
              alternateSubmitTitle={isTask ? done : submit}
              textPasteThresholdBytes={0}
              maxInputChars={PROVIDER_SEND_TURN_MAX_INPUT_CHARS}
              onAttach={(handle) => {
                input.current = handle;
                handle.setDocument(
                  { text, selectionStart: text.length, selectionEnd: text.length },
                  [],
                );
                return () => {
                  input.current = null;
                };
              }}
              onChange={(change) => {
                displayed.current = change.text;
                setError(null);
                setUserInputCustomAnswer(threadRef, request, q, change.text);
              }}
              onPasteImages={(fileURLs, _loading, providerFailed) => {
                if (!supportsAttachments || disabled)
                  return setError(m(msg("Could not paste images")));
                if (fileURLs.length === 0 && !providerFailed) return;
                void files.pick(() =>
                  addPastedImages({
                    key,
                    environmentId,
                    existingCount: 0,
                    fileURLs,
                    providerFailed,
                    onFailure: () => {},
                  }),
                );
              }}
              onSelectionChange={() => {}}
              onContentSizeChange={(_, h) => setContentHeight(h)}
              onSubmit={(alternate) => {
                if (canSend) send(alternate && isTask ? "done" : "reply");
              }}
            />
          </View>
        ) : (
          <View layout={{ flex: 1 }} />
        )}
        {props.stop}
        {(!isTask || hasReply) && button("arrow.up", submit, canSend, "reply")}
        {isTask && button("checkmark", done, !disabled && !blocked, "done")}
      </View>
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
