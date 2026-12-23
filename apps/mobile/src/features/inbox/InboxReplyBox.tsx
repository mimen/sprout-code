import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { useGT } from "gt-react-native";
import type { RefObject } from "react";
import { Keyboard } from "react-native";

import type { ComposerEditorHandle } from "../../components/ComposerEditor";
import { useComposerBottomInset } from "../../components/ComposerSurface";
import { useEnvironmentServerConfig } from "../../state/entities";
import { useEnvironmentPresentation } from "../../state/presentation";
import {
  removeComposerDraftAttachment,
  setComposerDraftText,
} from "../../state/use-composer-drafts";
import { useReplyFiles } from "../threads/ForkReplyComposer";
import { ThreadComposer } from "../threads/ThreadComposer";

const nothing = () => {};

/** The thread's own composer, writing to a bot about one entry. */
export function InboxReplyBox(props: {
  readonly thread: EnvironmentThreadShell;
  readonly bot: string;
  readonly draftKey: string;
  readonly ready: boolean;
  readonly disabled: boolean;
  readonly onSend: () => void;
  /** Stops the bot, while it works on this and there is nothing to send. */
  readonly onStop?: (() => void) | undefined;
  readonly onHeightChange: (height: number) => void;
  readonly editorRef?: RefObject<ComposerEditorHandle | null>;
}) {
  const gt = useGT();
  const { thread, draftKey } = props;
  const { presentation } = useEnvironmentPresentation(thread.environmentId);
  const serverConfig = useEnvironmentServerConfig(thread.environmentId);
  const files = useReplyFiles(draftKey, serverConfig);
  return (
    <ThreadComposer
      {...(props.editorRef ? { editorRef: props.editorRef } : {})}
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
      activeThreadBusy={props.onStop !== undefined}
      redirectsApproval={false}
      canStopThread={props.onStop !== undefined}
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
      onStopThread={props.onStop ?? nothing}
      onResumeQueue={null}
      onSendMessage={async () => null}
      onShowUsageLimits={nothing}
      canSwitchProvider={false}
      onHeightChange={props.onHeightChange}
      forkReply={{
        settingsDraftKey: undefined,
        hidesModel: true,
        ready: props.ready,
        bar: null,
        send: async () => {
          Keyboard.dismiss();
          props.onSend();
        },
      }}
    />
  );
}
