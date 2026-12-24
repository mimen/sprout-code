import type { ChatAttachment } from "@t3tools/contracts/chatAttachment";
import type {
  OrchestrationV2AppThread,
  OrchestrationV2PendingBackgroundTask,
} from "@t3tools/contracts/orchestrationV2";
import { isPullRequestWatchTask } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

export const BOT_HANDOFF_REFUSAL = "Bot threads stay on their machine and cannot be moved.";

export const BACKGROUND_WORK_STILL_RUNS =
  "Background commands or monitors are still running in this thread. Move it once they finish, or stop them and move it.";

/** Refuses moving fork bot threads, whose identity, inbox and schedules stay on their host. */
export const forkRefuseThreadHandoff = (
  thread: Pick<OrchestrationV2AppThread, "botId">,
): string | undefined => (thread.botId != null ? BOT_HANDOFF_REFUSAL : undefined);

/** Classifies non-PR-watch background tasks that would keep mutating the source checkout. */
export const forkBackgroundWorkBlocker = (
  tasks: ReadonlyArray<OrchestrationV2PendingBackgroundTask> | undefined,
): "subagents" | "background" | null => {
  if (!tasks || tasks.length === 0) return null;
  if (tasks.some((task) => task.kind === "subagent")) return "subagents";
  if (tasks.some((task) => !isPullRequestWatchTask(task))) return "background";
  return null;
};

const MAX_IMPORTED_MESSAGE_CHARS = 200_000;
const MAX_LISTED_ATTACHMENTS = 5;

/** Preserves attachment-only messages and notes dropped attachments within the 200k import limit. */
export const forkFormatImportedMessageText = (
  text: string,
  attachments: ReadonlyArray<Pick<ChatAttachment, "name">>,
): string | null => {
  const trimmed = text.trim();
  if (trimmed === "" && attachments.length === 0) return null;
  if (attachments.length === 0) return text.slice(0, MAX_IMPORTED_MESSAGE_CHARS);
  const shown = attachments.slice(0, MAX_LISTED_ATTACHMENTS).map((attachment) => attachment.name);
  const overflow = attachments.length - shown.length;
  const list = overflow > 0 ? `${shown.join(", ")}, and ${overflow} more` : shown.join(", ");
  const noun = attachments.length === 1 ? "attachment" : "attachments";
  const note = `[${attachments.length} ${noun} stayed on the source machine: ${list}]`;
  if (trimmed === "") return note.slice(0, MAX_IMPORTED_MESSAGE_CHARS);
  const budget = Math.max(0, MAX_IMPORTED_MESSAGE_CHARS - note.length - 2);
  return `${text.slice(0, budget)}\n\n${note}`;
};

export const forkBackgroundBlockerMessage = (
  tasks: ReadonlyArray<OrchestrationV2PendingBackgroundTask> | undefined,
  subagentsMessage: string,
): string | null => {
  const blocker = forkBackgroundWorkBlocker(tasks);
  return blocker === "subagents"
    ? subagentsMessage
    : blocker === "background"
      ? BACKGROUND_WORK_STILL_RUNS
      : null;
};

export const forkLinkGoneMessage = (label: string): string =>
  `The link to ${label} is gone; a copy of this thread may already be running there. Re-link and try again, or dismiss to continue here.`;

export const forkLinkGone = <Id, E>(
  links: { readonly get: (id: Id) => Effect.Effect<Option.Option<unknown>, E> },
  handoff: {
    readonly confirmingImport?: boolean;
    readonly environmentId: Id;
    readonly label: string;
  },
  failureCode?: string,
): Effect.Effect<string | undefined> =>
  handoff.confirmingImport !== true
    ? Effect.undefined
    : failureCode === "capability_denied"
      ? Effect.succeed(forkLinkGoneMessage(handoff.label))
      : links.get(handoff.environmentId).pipe(
          Effect.orElseSucceed(() => Option.none()),
          Effect.map((found) =>
            Option.isNone(found) ? forkLinkGoneMessage(handoff.label) : undefined,
          ),
        );

export const forkRefusedHandoffOptions = <
  Id,
  L extends { readonly environmentId: Id; readonly label: string },
>(
  links: ReadonlyArray<L>,
  reason: string,
) => ({
  options: links.map((link) => ({
    environmentId: link.environmentId,
    label: link.label,
    projectId: null,
    reason,
  })),
  scratch: false,
});
