import {
  type EnvironmentId,
  type ThreadId,
  PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
} from "@t3tools/contracts";
import { isPasteAsTextShortcut } from "@t3tools/client-runtime/text-paste";
import { Option } from "effect";
import { useGT } from "gt-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  composerFileNeedsReattach,
  composerTargetKey,
  type DraftId,
  useComposerDraftStore,
  useComposerThreadDraft,
} from "../../composerDraftStore";
import { composerRequiresModifier } from "@t3tools/client-runtime/composer-shortcut-context";
import { useClientSettings, useEnvironmentSettings } from "../../hooks/useSettings";
import { useTheme } from "../../hooks/useTheme";
import { readResizeImageAttachments } from "../../hooks/useResizeImageAttachments";
import { prepareImageForAttachment } from "../../lib/imageCompression";
import {
  releaseAttachmentUpload,
  releaseDraftAttachment,
  startAttachmentUpload,
} from "../../lib/attachmentUploadQueue";
import { cn, isMacPlatform } from "../../lib/utils";
import { countQuestionAttachments } from "../../questionAttachments";
import { useEnvironment } from "../../state/environments";
import { usePreparedConnection } from "../../state/session";
import {
  ComposerPromptEditorTiptap,
  type ComposerPromptEditorHandle,
} from "../ComposerPromptEditorTiptap";
import { toastManager } from "../ui/toast";
import {
  ComposerAttachButton,
  ComposerAttachInput,
  ComposerAttachmentFileList,
  ComposerAttachmentMediaRow,
  ComposerFilePreviewDialog,
} from "./ComposerAttachmentStrip";
import {
  clipboardHtmlImageContent,
  clipboardImageNotReady,
  environmentFileUploadLimit,
  fileAttachmentStagingLimit,
  fileFitsUploadLimit,
  imagesToAttachBesidePastedText,
  readComposerImageBytes,
  shouldHandleComposerAttachmentPaste,
} from "./composerAttachmentFiles";
import { ExpandedImageDialog } from "./ExpandedImageDialog";
import type { ExpandedImagePreview } from "./ExpandedImagePreview";
import { composerPromptTypography } from "./forkComposerTypography";
import { usePreparingComposerImages } from "./preparingComposerImages";
import { useComposerAttachmentIntake } from "./useComposerAttachmentIntake";
import { splitTransferredFiles } from "./workspaceFileDrop";

interface InboxComposerProps {
  draftId: DraftId;
  draftIds?: readonly DraftId[];
  environmentId: EnvironmentId;
  threadId: ThreadId;
  value: string;
  onChange: (value: string) => void;
  onAttach?: () => void;
  ariaLabel: string;
  placeholder: string;
  compact: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  /** Sends on the user's send shortcut. Without it, Enter only starts a new line. */
  onSubmit?: () => void;
}

export function ForkInboxComposer(props: InboxComposerProps) {
  return <InboxComposerSlot key={props.draftId} {...props} />;
}

function InboxComposerSlot(props: InboxComposerProps) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState<boolean | null>(null);
  const [active, setActive] = useState(false);
  const [focusOnMount, setFocusOnMount] = useState(false);
  const draftHasFiles = useComposerDraftStore((state) => {
    const draft = state.draftsByThreadKey[props.draftId];
    return Boolean(draft && (draft.images.length > 0 || draft.files.length > 0));
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- mount Tiptap only for visible requests, after the route has committed.
  useLayoutEffect(() => {
    const element = host.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(Boolean(entry?.isIntersecting)),
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div
      ref={host}
      className={cn(
        "min-w-0",
        props.compact
          ? "rounded-lg border border-input px-2 py-1 focus-within:border-ring focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring/25"
          : "px-3 pt-1.5",
      )}
      onFocus={() => setActive(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) {
          setActive(false);
          setFocusOnMount(false);
        }
      }}
    >
      {active ||
      focusOnMount ||
      (visible !== null && (visible || props.autoFocus || draftHasFiles || props.value)) ? (
        <AnswerEditor {...props} autoFocus={Boolean(props.autoFocus || focusOnMount)} />
      ) : (
        <button
          type="button"
          aria-label={props.ariaLabel}
          disabled={props.disabled}
          onFocus={() => setFocusOnMount(true)}
          onClick={() => setFocusOnMount(true)}
          className={cn(
            composerPromptTypography,
            "block w-full text-start",
            "truncate leading-relaxed text-placeholder",
            props.compact || props.onSubmit ? "min-h-7" : "min-h-[2lh]",
          )}
        >
          {props.placeholder}
        </button>
      )}
    </div>
  );
}

function AnswerEditor({
  draftId,
  draftIds,
  threadId,
  environmentId,
  compact,
  disabled = false,
  value,
  onChange,
  onAttach,
  ariaLabel,
  placeholder,
  autoFocus,
  onSubmit,
}: InboxComposerProps) {
  const gt = useGT();
  const editor = useRef<ComposerPromptEditorHandle>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [cursor, setCursor] = useState(value.length);
  const [preview, setPreview] = useState<ExpandedImagePreview | null>(null);
  const [fileId, setFileId] = useState<string | null>(null);
  const { resolvedTheme } = useTheme();
  const sendShortcut = useClientSettings((settings) => settings.sendShortcut);
  const richTextEnabled = useEnvironmentSettings(environmentId, (s) => s.composerRichTextEnabled);
  const { images, files } = useComposerThreadDraft(draftId);
  const key = composerTargetKey(draftId);
  const preparing = usePreparingComposerImages(key);
  const serverConfig = useEnvironment(environmentId)?.serverConfig ?? null;
  const supportsAttachmentUploads = serverConfig !== null;
  const { maxFileAttachmentBytes, indirectRoute } = environmentFileUploadLimit(
    serverConfig,
    Option.getOrNull(usePreparedConnection(environmentId)),
  );
  const fileStagingLimit = fileAttachmentStagingLimit({
    attachmentUploadsCapabilityKnown: supportsAttachmentUploads,
    supportsAttachmentUploads,
    maxFileAttachmentBytes,
  });
  const promptRef = useRef(value);
  const imagesRef = useRef(images);
  const filesRef = useRef(files);
  const blocked = useRef(disabled);
  const pasteAsTextUntil = useRef(0);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- attachment intake reads the latest committed draft during asynchronous pastes.
  useLayoutEffect(() => {
    promptRef.current = value;
    imagesRef.current = images;
    filesRef.current = files;
    blocked.current = disabled;
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- focus requested by the clarification action after the editor mounts.
  useLayoutEffect(() => {
    if (autoFocus) editor.current?.focusAtEnd();
  }, [autoFocus]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- send staged files to the environment that owns this question.
  useEffect(() => {
    if (!supportsAttachmentUploads || disabled) return;
    for (const image of [...images, ...files]) {
      if (
        image.type === "file" &&
        (composerFileNeedsReattach(image) ||
          !fileFitsUploadLimit(image, maxFileAttachmentBytes, environmentId))
      )
        continue;
      startAttachmentUpload({ environmentId, image, draftTarget: draftId });
    }
  }, [
    images,
    files,
    draftId,
    environmentId,
    maxFileAttachmentBytes,
    supportsAttachmentUploads,
    disabled,
  ]);

  const { addComposerAttachments, removeComposerImage, foldPastedText } =
    useComposerAttachmentIntake({
      activeThreadId: threadId,
      activePendingProgress: null,
      activePendingIsResponding: disabled,
      pendingUserInputs: [],
      supportsQuestionAttachments: supportsAttachmentUploads,
      isLiteralPendingAnswer: false,
      projectSelectionRequired: false,
      questionAttachmentTarget: draftId,
      attachmentTargetKey: key,
      attachmentDraftTarget: draftId,
      fileStagingLimit,
      indirectUploadRoute: indirectRoute,
      promptRef,
      composerImagesRef: imagesRef,
      composerFilesRef: filesRef,
      composerEditorRef: editor,
      isRevertingCheckpointRef: blocked,
      setThreadError: (_, error) => {
        if (error) toastManager.add({ type: "error", title: error });
      },
      countReservedAttachments: () => countQuestionAttachments(draftIds ?? [draftId]),
      addComposerImage: (image) => useComposerDraftStore.getState().addImages(draftId, [image]),
      addComposerImagesToDraft: (items) =>
        useComposerDraftStore.getState().addImages(draftId, items),
      addComposerFilesToDraft: (items) =>
        useComposerDraftStore.getState().addFiles(draftId, items, { appendReference: false }),
      removeComposerImageFromDraft: (id) => {
        releaseAttachmentUpload(id);
        useComposerDraftStore.getState().removeImage(draftId, id);
      },
      // Answers carry their attachments separately from their text.
      insertAttachmentReferences: () => false,
    });
  const removeFile = (id: string) => {
    if (disabled) return;
    const file = files.find((entry) => entry.id === id);
    if (file) releaseDraftAttachment(file);
    useComposerDraftStore.getState().removeFile(draftId, id);
  };
  const pick = (selected: File[]) => {
    if (!selected.length || disabled) return;
    if (!supportsAttachmentUploads) {
      toastManager.add({
        type: "error",
        title: gt`This server does not support file attachments.`,
      });
      return;
    }
    onAttach?.();
    void addComposerAttachments(selected, { skipImageInlineChip: true });
  };
  const file = files.find((entry) => entry.id === fileId);
  const attachmentProps = {
    environmentId,
    attachmentDraftTarget: draftId,
    canOperateThread: !disabled,
    supportsAttachmentUploads,
    maxFileAttachmentBytes,
    onRemoveFile: removeFile,
  };
  return (
    <div
      className="min-w-0"
      onKeyDownCapture={(event) => {
        pasteAsTextUntil.current = isPasteAsTextShortcut(event, isMacPlatform(navigator.platform))
          ? Date.now() + 1000
          : 0;
      }}
      onDragOverCapture={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = disabled ? "none" : "copy";
      }}
      onDropCapture={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.stopPropagation();
        pick(splitTransferredFiles(event.dataTransfer).files);
      }}
    >
      {(images.length > 0 || preparing.length > 0) && (
        <ComposerAttachmentMediaRow
          {...attachmentProps}
          images={images}
          expandedImages={images}
          preparingImages={preparing}
          videos={[]}
          pendingSnapShotAnimations={[]}
          pendingSnapShotIds={[]}
          uncommittedSnapShotIds={[]}
          nonPersistedImageIds={[]}
          snapShotAnimations={false}
          onExpandImage={setPreview}
          onSaveImageEdit={async (id, source) => {
            const prepared = await prepareImageForAttachment(
              source,
              PROVIDER_SEND_TURN_MAX_IMAGE_BYTES,
              { resize: readResizeImageAttachments() },
            ).catch(() => null);
            if (!prepared?.ok) return null;
            await readComposerImageBytes(prepared.file);
            if (blocked.current) return null;
            const store = useComposerDraftStore.getState();
            releaseAttachmentUpload(id);
            if (!store.replaceImageFile(draftId, id, prepared.file)) return null;
            const saved = store.getComposerDraft(draftId)?.images.find((image) => image.id === id);
            return saved ? { src: saved.previewUrl, file: saved.file } : null;
          }}
          onFileOpen={(entry) => setFileId(entry.id)}
          onRemoveImage={removeComposerImage}
        />
      )}
      {files.length > 0 && (
        <ComposerAttachmentFileList
          {...attachmentProps}
          files={files}
          resolvedTheme={resolvedTheme}
          fileStagingLimit={fileStagingLimit}
          onPreviewFile={setFileId}
        />
      )}
      {file && (
        <ComposerFilePreviewDialog
          file={file}
          onRemove={removeFile}
          onPreviewFileIdChange={setFileId}
        />
      )}
      {preview && <ExpandedImageDialog preview={preview} onClose={() => setPreview(null)} />}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1 py-0.5">
          <ComposerPromptEditorTiptap
            editorRef={editor}
            draftKey={key}
            answeringQuestion
            ariaLabel={ariaLabel}
            value={value}
            cursor={cursor}
            richTextEnabled={richTextEnabled}
            contextRecords={new Map()}
            skills={[]}
            disabled={disabled}
            placeholder={placeholder}
            className={
              compact
                ? "min-h-[calc(1lh+--spacing(2))] max-h-32"
                : onSubmit
                  ? "min-h-[1lh] max-h-60"
                  : ""
            }
            onCommandKeyDown={(key, event) => {
              if (key !== "Enter" || !onSubmit || event.shiftKey || event.isComposing) return false;
              if (composerRequiresModifier(sendShortcut, value) && !event.metaKey && !event.ctrlKey)
                return false;
              onSubmit();
              return true;
            }}
            onChange={(text, position, _, __, ___, changed) => {
              setCursor(position);
              if (changed) onChange(text);
            }}
            onPaste={(event, readClipboard) => {
              if (disabled) return;
              const transfer = splitTransferredFiles(event.clipboardData);
              if (clipboardImageNotReady({ types: event.clipboardData.types, ...transfer })) {
                event.preventDefault();
                event.stopPropagation();
                toastManager.add({
                  type: "error",
                  title: gt`The pasted image has not finished copying. Paste again in a moment.`,
                });
                return;
              }
              const pasted = transfer.files;
              const plainText = event.clipboardData.getData("text/plain");
              const html = pasted.length
                ? clipboardHtmlImageContent(event.clipboardData.getData("text/html"))
                : "none";
              const bypassAutoAttachment = Date.now() < pasteAsTextUntil.current;
              pasteAsTextUntil.current = 0;
              const input = { files: pasted, plainText, bypassAutoAttachment };
              if (
                pasted.length &&
                shouldHandleComposerAttachmentPaste({
                  ...input,
                  htmlIsOnlyImage: html === "only-image",
                })
              ) {
                event.preventDefault();
                event.stopPropagation();
                pick(pasted);
                return;
              }
              pick(
                imagesToAttachBesidePastedText({
                  ...input,
                  htmlHasImageAndText: html === "image-and-text",
                }),
              );
              const paste = readClipboard(bypassAutoAttachment);
              if (
                supportsAttachmentUploads &&
                !paste.context &&
                foldPastedText(paste.text, bypassAutoAttachment)
              ) {
                onAttach?.();
                event.preventDefault();
                event.stopPropagation();
              }
            }}
          />
        </div>
        {!disabled && supportsAttachmentUploads && (
          <>
            <ComposerAttachInput ref={picker} onPickFiles={pick} />
            <ComposerAttachButton onOpenPicker={() => picker.current?.click()} />
          </>
        )}
      </div>
    </div>
  );
}
