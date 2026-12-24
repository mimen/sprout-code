// fork: live-turn-guard
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2AppThread } from "@t3tools/contracts/orchestrationV2";
import * as Effect from "effect/Effect";

/** Returns true when a subagent thread's parent is settled, archived, or deleted. */
export const forkParentAbandonedSubagent = Effect.fn("Orchestrator.forkParentAbandonedSubagent")(
  function* <E>(
    thread: Pick<OrchestrationV2AppThread, "lineage">,
    readParent: (
      parentId: ThreadId,
    ) => Effect.Effect<
      Pick<OrchestrationV2AppThread, "settledOverride" | "archivedAt" | "deletedAt"> | undefined,
      E
    >,
  ) {
    if (
      thread.lineage.relationshipToParent !== "subagent" ||
      thread.lineage.parentThreadId === null
    ) {
      return false;
    }
    const parent = yield* readParent(thread.lineage.parentThreadId);
    if (parent === undefined) return false;
    return (
      parent.settledOverride === "settled" ||
      parent.archivedAt !== null ||
      parent.deletedAt !== null
    );
  },
);
