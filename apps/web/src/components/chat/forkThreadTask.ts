import { forkTaskAnswer } from "@t3tools/client-runtime/state/fork-bots";
import type { PendingUserInputProgress } from "../../pendingUserInput";
import type { PendingUserInput } from "../../session-logic";

export interface ForkTaskClick {
  requestId: string;
  questionId: string;
  done: boolean;
}

type Progress = PendingUserInputProgress<PendingUserInput["questions"][number]>;

export function forkThreadTask(
  request: PendingUserInput | null,
  progress: Progress,
  voiceBusy: boolean,
  advance: (click: ForkTaskClick) => void,
) {
  const question = progress.activeQuestion;
  if (!request || !question?.forkTask) return null;
  return {
    reply: !!progress.customAnswer.trim() || !!progress.activeDraft?.attachmentCount,
    blocked: voiceBusy || !!progress.activeDraft?.attachmentsBlocked,
    onSubmit: (done: boolean) =>
      advance({ requestId: request.requestId, questionId: question.id, done }),
  };
}

// A keyboard submission has no click. Only the button for this revision can mark a task done.
export function forkThreadTaskAnswers(
  request: PendingUserInput,
  progress: Progress,
  click?: ForkTaskClick,
) {
  const question = progress.activeQuestion;
  if (!question?.forkTask || progress.activeDraft?.attachmentsBlocked) return null;
  if (click && (click.requestId !== request.requestId || click.questionId !== question.id))
    return null;
  const reply = progress.customAnswer.trim();
  if (!reply && !progress.activeDraft?.attachmentCount && !click?.done) return null;
  return { [question.id]: forkTaskAnswer(reply, click?.done === true) };
}
