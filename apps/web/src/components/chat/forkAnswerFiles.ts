import type { ScopedThreadRef, RuntimeRequestId, UserInputAttachments } from "@t3tools/contracts";
import type { PendingUserInputDraftAnswer } from "@t3tools/client-runtime/state/pending-user-input";
import { msg } from "gt-react";
import { m } from "../../i18n/messages";
import { useComposerDraftStore } from "../../composerDraftStore";
import {
  questionAttachmentDraftId,
  useQuestionAttachmentPreparation,
  usePendingUserInputAnswers,
} from "../../questionAttachments";
import {
  getUploadedAttachments,
  refreshExpiredAttachmentUploads,
} from "../../lib/attachmentUploadQueue";
import { useEnvironment } from "../../state/environments";
import { composerDraftContentChanged } from "./composerSend.logic";
import { answerContextRecords, projectPendingUserInputAnswer } from "../../pendingUserInput";

export function useForkAnswerFiles(
  ref: ScopedThreadRef,
  requestId: RuntimeRequestId | undefined,
  questionId: string | undefined,
) {
  const { environmentId, threadId } = ref;
  const key =
    requestId && questionId
      ? questionAttachmentDraftId(environmentId, threadId, requestId, questionId)
      : null;
  const draft = useComposerDraftStore((state) =>
    key ? (state.draftsByThreadKey[key] ?? null) : null,
  );
  const preparing = useQuestionAttachmentPreparation((state) =>
    key ? (state.counts[key] ?? 0) : 0,
  );
  const environment = useEnvironment(key ? environmentId : null);
  const files = draft ? [...draft.images, ...draft.files] : [];
  const blocked = preparing > 0 || (files.length > 0 && !environment?.serverConfig);
  return {
    blocked,
    count: files.length,
    async prepare(
      draftKey: string,
      stored: Record<string, PendingUserInputDraftAnswer>,
      answers: Record<string, unknown>,
    ) {
      if (!key || !questionId) return { answers };
      const changed = () => {
        const latest = usePendingUserInputAnswers.getState()[draftKey];
        return (
          (latest !== stored && (latest !== undefined || Object.keys(stored).length > 0)) ||
          (useQuestionAttachmentPreparation.getState().counts[key] ?? 0) > 0 ||
          composerDraftContentChanged(draft, useComposerDraftStore.getState().getComposerDraft(key))
        );
      };
      const review = () => ({
        error: m(msg("Answer changed while preparing attachments. Review it and send again.")),
      });
      if (changed()) return review();
      if (files.length)
        await refreshExpiredAttachmentUploads({ environmentId, images: files, draftTarget: key });
      if (changed()) return review();
      const uploaded = getUploadedAttachments({ environmentId, images: files });
      if (!uploaded)
        return {
          error: m(msg("Wait for attachments to finish uploading, or remove failed uploads.")),
        };
      const thread = useComposerDraftStore.getState().getComposerDraft(ref);
      const value = projectPendingUserInputAnswer(
        answers[questionId],
        answerContextRecords(draft, thread),
      );
      return {
        answers: { ...answers, [questionId]: value },
        ...(uploaded.length
          ? { attachmentsByQuestionId: { [questionId]: uploaded as UserInputAttachments[string] } }
          : {}),
      };
    },
  };
}
