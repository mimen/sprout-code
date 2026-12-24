import type { ComponentProps } from "react";
import { ThreadTimeline } from "./ThreadTimeline";
import { ForkQuestionsContext, type ForkQuestions } from "./useForkQuestions";

export function ForkThreadTimeline({
  questions,
  ...props
}: ComponentProps<typeof ThreadTimeline> & { questions: ForkQuestions }) {
  return (
    <ForkQuestionsContext value={questions}>
      <ThreadTimeline {...props} />
    </ForkQuestionsContext>
  );
}
