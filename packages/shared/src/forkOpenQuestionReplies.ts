import type { TurnFoldReplyEntry, TurnFoldUnreadHandler } from "./turnFoldReplies.ts";

/** Finds the reply each open question follows, past whatever an agent does while it asks. */
export const openQuestionReplies =
  (
    replyBefore: (
      entries: ReadonlyArray<TurnFoldReplyEntry>,
      index: number,
      skip: (entry: TurnFoldReplyEntry) => boolean,
    ) => { readonly id: string } | null,
    asking: (entry: TurnFoldReplyEntry, onUnread: TurnFoldUnreadHandler | undefined) => boolean,
  ) =>
  (
    entries: ReadonlyArray<TurnFoldReplyEntry>,
    onUnread?: TurnFoldUnreadHandler,
  ): ReadonlySet<string> => {
    const ids = new Set<string>();
    for (const [index, entry] of entries.entries()) {
      if (entry.kind !== "open-question") continue;
      const reply = replyBefore(
        entries,
        index,
        (skipped) =>
          skipped.kind === "open-question" ||
          skipped.kind === "question-answer" ||
          skipped.kind === "interactive-pause" ||
          asking(skipped, onUnread),
      );
      if (reply !== null) ids.add(reply.id);
    }
    return ids;
  };
