import { forkAttachmentQuestionId, forkPriorDrafts } from "@t3tools/client-runtime/state/fork-bots";
import { userInputDraftKey } from "@t3tools/client-runtime/state/thread-requests";
import {
  setPendingUserInputCustomAnswer,
  type PendingUserInputQuestion,
} from "@t3tools/client-runtime/state/pending-user-input";
import type { ScopedThreadRef, RuntimeRequestId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useShallow } from "zustand/react/shallow";
import { useComposerDraftStore } from "../../composerDraftStore";
import { threadContextsReferencedByAnswer } from "../../pendingUserInput";
import {
  countQuestionAttachments,
  moveDraftAttachments,
  questionAttachmentDraftId,
  usePendingUserInputAnswers,
} from "../../questionAttachments";
import { Button } from "../ui/button";

type Props = {
  threadRef: ScopedThreadRef;
  requestId: RuntimeRequestId;
  question: PendingUserInputQuestion & {
    forkRevision?: number | undefined;
    forkSignInInstanceId?: string | undefined;
  };
  inThread?: boolean;
};

export function ForkPriorDrafts(props: Props) {
  const { question } = props;
  if (!question.forkRevision || question.forkSignInInstanceId) return null;
  return <PriorDraftList {...props} />;
}

function PriorDraftList({ threadRef, requestId, question, inThread }: Props) {
  const gt = useGT();
  const { environmentId, threadId } = threadRef;
  const key = userInputDraftKey(environmentId, threadId, requestId);
  const stored = usePendingUserInputAnswers((state) => state[key]);
  const attachmentKey = (id: string) =>
    questionAttachmentDraftId(environmentId, threadId, requestId, id);
  const target = attachmentKey(question.id);
  const files = useComposerDraftStore(
    useShallow((state) => {
      const entries: Record<string, (typeof state.draftsByThreadKey)[string]> = {};
      for (const [id, draft] of Object.entries(state.draftsByThreadKey)) {
        if (!draft || (!draft.images.length && !draft.files.length)) continue;
        const qid = forkAttachmentQuestionId(id, attachmentKey);
        if (qid) entries[qid] = draft;
      }
      return entries;
    }),
  );

  const prior = forkPriorDrafts(question.forkRevision, stored ?? {}, Object.keys(files));
  const empty = (draft: typeof stored) =>
    !draft?.[question.id]?.customAnswer &&
    !draft?.[question.id]?.selectedOptionValues?.length &&
    !question.initialAnswer;
  const current = files[question.id];
  if (!prior.length && (inThread || !current)) return null;
  return (
    <div className="mt-3 flex flex-col gap-3">
      {!inThread && current && (
        <p className="text-sm wrap-anywhere">
          {[...current.images, ...current.files].map((file) => file.name).join(", ")}
        </p>
      )}
      {prior.map(({ questionId, revision, draft }) => {
        const source = attachmentKey(questionId);
        const text = draft.customAnswer;
        const sourceDraft = files[questionId];
        const attachments =
          sourceDraft && [...sourceDraft.images, ...sourceDraft.files].map((file) => file.name);
        const restore = () => {
          const latest = usePendingUserInputAnswers.getState()[key];
          if (
            !text?.trim() ||
            !empty(latest) ||
            latest?.[questionId] !== draft ||
            question.allowCustomAnswer === false
          )
            return;
          const store = useComposerDraftStore.getState();
          const refs = threadContextsReferencedByAnswer(
            text,
            store.getComposerDraft(source)?.threadContexts ?? [],
          );
          if (refs.length) store.addThreadContexts(target, refs, { appendReference: false });
          usePendingUserInputAnswers.setState({
            [key]: {
              ...latest,
              [question.id]: setPendingUserInputCustomAnswer(question, undefined, text),
            },
          });
        };
        return (
          <section key={questionId} className="flex flex-col gap-1.5 border-s-2 ps-3 text-sm">
            <div className="text-xs font-medium text-muted-foreground">
              {gt`Previous answer draft`} · v{revision}
            </div>
            {draft.selectedOptionValues?.length ? (
              <p>{draft.selectedOptionValues.join(", ")}</p>
            ) : null}
            {text?.trim() && <p className="whitespace-pre-wrap wrap-anywhere">{text}</p>}
            {attachments && <p className="text-xs wrap-anywhere">{attachments.join(", ")}</p>}
            <div className="flex flex-wrap gap-2">
              {text?.trim() && empty(stored) && question.allowCustomAnswer !== false && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={restore}
                >{gt`Restore text`}</Button>
              )}
              {attachments && !files[question.id] && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (
                      useComposerDraftStore.getState().getComposerDraft(source) === sourceDraft &&
                      !countQuestionAttachments([target])
                    )
                      moveDraftAttachments(source, target);
                  }}
                >{gt`Restore attachments`}</Button>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}
