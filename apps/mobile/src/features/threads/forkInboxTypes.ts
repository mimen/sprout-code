import type { ForkBackgroundAction, forkInboxTasks } from "@t3tools/client-runtime/state/fork-bots";
import type { OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts";
import type { useForkReviewCursor } from "../../state/use-fork-review-cursor";

export type BotTask = ReturnType<typeof forkInboxTasks>[number];
export type Task = BotTask | ForkBackgroundAction;

export interface ForkInboxBarProps extends ReturnType<typeof useForkReviewCursor> {
  readonly task?: Task | undefined;
  readonly responding?: boolean;
  readonly card?: OrchestrationV2ProjectedTurnItem | undefined;
  readonly wakeActions: readonly {
    readonly id: string;
    readonly title: string;
    readonly disabled?: boolean;
    readonly wake: () => void;
  }[];
  readonly onLater?: ((until: string) => void) | undefined;
}
