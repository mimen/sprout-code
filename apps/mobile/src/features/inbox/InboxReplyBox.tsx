import { useAtomValue } from "@effect/atom-react";
import type { ForkInboxSubject } from "@t3tools/client-runtime/state/fork-inbox-actions";
import { forkInboxVersionId } from "@t3tools/client-runtime/state/fork-inbox-list";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { AuthOrchestrationOperateScope, forkInboxReply } from "@t3tools/contracts";
import { useGT } from "gt-react-native";
import { type ReactNode, type RefObject, useRef } from "react";

import type { ComposerEditorHandle } from "../../components/ComposerEditor";
import { useComposerBottomInset } from "../../components/ComposerSurface";
import * as Dialog from "../../components/ui/Dialog";
import { useEnvironmentServerConfig, useThreadShell } from "../../state/entities";
import { inboxActions, inboxMessageDraftKey, inboxSession } from "../../state/fork-inbox-list";
import { useEnvironmentPresentation } from "../../state/presentation";
import { useEnvironmentScope } from "../../state/session";
import {
  removeComposerDraftAttachment,
  setComposerDraftText,
  useComposerDraft,
} from "../../state/use-composer-drafts";
import { useReplyFiles } from "../threads/ForkReplyComposer";
import { ThreadComposer } from "../threads/ThreadComposer";
import { uploadedFiles } from "./useInboxAnswer";

const nothing = () => {};
export type InboxEditorRef = RefObject<ComposerEditorHandle | null>;

/** The thread's own composer, writing to a bot about one entry. */
export function InboxReplyBox(props: {
  readonly thread: EnvironmentThreadShell;
  readonly bot: string;
  readonly draftKey: string;
  readonly ready: boolean;
  readonly disabled: boolean;
  readonly onSend: () => void;
  readonly onHeightChange: (height: number) => void;
  readonly onFocusChange?: ((focused: boolean) => void) | undefined;
  /** For a page that moves the focus itself. */
  readonly editorRef?: InboxEditorRef | undefined;
  /** What the reply is to, where the page has more than one thing to reply to. */
  readonly target?: ReactNode;
}) {
  const gt = useGT();
  const { thread, draftKey } = props;
  const ownEditor = useRef<ComposerEditorHandle | null>(null);
  const editor = props.editorRef ?? ownEditor;
  const { presentation } = useEnvironmentPresentation(thread.environmentId);
  const serverConfig = useEnvironmentServerConfig(thread.environmentId);
  const files = useReplyFiles(draftKey, serverConfig);
  return (
    <ThreadComposer
      editorRef={editor}
      canOperateThread={!props.disabled}
      placeholder={gt`Reply to ${{ bot: props.bot }}`}
      promptSuggestion={null}
      bottomInset={useComposerBottomInset()}
      connectionState={presentation?.connection.phase ?? "offline"}
      environmentLabel={presentation?.entry.target.label ?? null}
      selectedThread={thread}
      hasCompactableConversation={false}
      compactBeforeSend={null}
      offersSideChat={false}
      serverConfig={serverConfig}
      queueCount={0}
      activeThreadBusy={false}
      redirectsApproval={false}
      canStopThread={false}
      environmentId={thread.environmentId}
      projectCwd={thread.worktreePath}
      sendBlockedReason={props.disabled ? gt`This connection cannot submit answers.` : null}
      draftKey={draftKey}
      followUpBehavior="queue"
      canSteerActiveTurn={false}
      hidden={false}
      onChangeDraftMessage={(text) => setComposerDraftText(draftKey, text)}
      onPickDraftMedia={(source) => files.pick(source)}
      onPickDraftFiles={() => files.pick("files")}
      onNativePasteImages={files.pasteImages}
      onNativePasteText={files.pasteText}
      onRemoveDraftImage={(id) => removeComposerDraftAttachment(draftKey, id)}
      onStopThread={nothing}
      onResumeQueue={null}
      onSendMessage={async () => null}
      onShowUsageLimits={nothing}
      canSwitchProvider={false}
      onHeightChange={props.onHeightChange}
      {...(props.onFocusChange ? { onEditorFocusChange: props.onFocusChange } : {})}
      forkReply={{
        settingsDraftKey: undefined,
        hidesModel: true,
        ready: props.ready,
        bar: props.target ?? null,
        send: async () => {
          // `Keyboard.dismiss` does not reach the native editor.
          editor.current?.blur();
          props.onSend();
        },
      }}
    />
  );
}

/** The reply box where the entry is not itself a question: it writes to the bot about it. */
export function InboxMessageReply(props: {
  readonly entry: ForkInboxSubject;
  readonly bot: string;
  readonly onSent?: () => void;
  /** How the message names what it is about. */
  readonly write?: (reply: string) => string;
  readonly onHeight: (height: number) => void;
  readonly onFocusChange?: (focused: boolean) => void;
  readonly editorRef?: InboxEditorRef;
}) {
  const { entry } = props;
  const gt = useGT();
  const thread = useThreadShell(entry);
  const canOperate = useEnvironmentScope(entry.environmentId, AuthOrchestrationOperateScope);
  const draftKey = inboxMessageDraftKey(forkInboxVersionId(entry));
  const draft = useComposerDraft(draftKey);
  // The words stay in the box until they leave, where the page stays open. Once is enough.
  const sending = useAtomValue(inboxSession.stateAtom, (state) =>
    state.pending.some(({ kind, label }) => kind === "reply" && label === entry.title),
  );
  if (!thread) return null;
  return (
    <InboxReplyBox
      thread={thread}
      bot={props.bot}
      draftKey={draftKey}
      ready={!sending && (draft.text.trim() !== "" || draft.attachments.length > 0)}
      disabled={!canOperate}
      onHeightChange={props.onHeight}
      onFocusChange={props.onFocusChange}
      editorRef={props.editorRef}
      onSend={() => {
        const attachments = uploadedFiles(draftKey, entry.environmentId);
        if (attachments === null)
          return Dialog.alert(
            gt`Attachments are not ready`,
            gt`Wait for uploads to finish, or retry failed uploads.`,
          );
        const text = props.write
          ? props.write(draft.text)
          : forkInboxReply(entry.title, draft.text);
        inboxActions.reply(entry, { text, attachments });
        props.onSent?.();
      }}
    />
  );
}
