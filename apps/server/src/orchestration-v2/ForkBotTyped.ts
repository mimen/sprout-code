import { isForkBotChatMessage, MessageId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

const TYPED_WINDOW_DAYS = 14;

/**
 * How many messages the user typed to each bot thread over the last two weeks, most first. SQL
 * drops what a schedule or an agent sent; `isForkBotChatMessage` decides the rest, as it does when
 * a message moves its bot into the user's threads.
 */
export const loadForkBotTyped = Effect.fn("ForkBotTyped.load")(function* (
  sql: SqlClient.SqlClient,
) {
  const since = DateTime.formatIso(
    DateTime.subtract(yield* DateTime.now, { days: TYPED_WINDOW_DAYS }),
  );
  const rows = yield* sql<{
    readonly threadId: string;
    readonly id: string;
    readonly text: string;
  }>`
    SELECT
      message.thread_id AS "threadId",
      message.message_id AS "id",
      substr(json_extract(message.payload_json, '$.text'), 1, 400) AS "text"
    FROM orchestration_v2_projection_threads thread
    CROSS JOIN orchestration_v2_projection_messages message
      INDEXED BY orchestration_v2_projection_messages_latest_user_idx
      ON message.thread_id = thread.thread_id
    WHERE thread.deleted_at IS NULL
      AND thread.archived_at IS NULL
      AND json_extract(thread.payload_json, '$.botId') IS NOT NULL
      AND message.role = 'user'
      AND message.updated_at >= ${since}
      AND json_extract(message.payload_json, '$.createdBy') = 'user'
      AND json_extract(message.payload_json, '$.scheduledTaskId') IS NULL
      AND json_extract(message.payload_json, '$.senderThreadId') IS NULL
      AND json_extract(message.payload_json, '$.linkedSender') IS NULL
      AND json_extract(message.payload_json, '$.idleCompaction') IS NULL
  `;
  const counts = new Map<string, number>();
  for (const { threadId, id, text } of rows) {
    if (!isForkBotChatMessage({ id: MessageId.make(id), text, createdBy: "user" })) continue;
    counts.set(threadId, (counts.get(threadId) ?? 0) + 1);
  }
  return [...counts]
    .map(([threadId, count]) => ({ threadId: ThreadId.make(threadId), count }))
    .toSorted((left, right) => right.count - left.count);
});
