import { OrchestrationV2TurnItemJson } from "@t3tools/contracts/orchestrationV2";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import type * as SqlClient from "effect/sql/SqlClient";
import type * as Statement from "effect/sql/Statement";

import { ORCHESTRATION_V2_PROJECTION_SCHEMA_VERSION } from "./ProjectionStore.ts";
import { expireToolItemOutput } from "./toolItemStorage.ts";

const COMPACTED_OUTPUT_DAYS = 2;
const OUTPUT_PAGE_SIZE = 10;
const MIN_EXPIRED_ITEM_BYTES = 4 * 1024;

const decodeItem = Schema.decodeUnknownOption(Schema.fromJsonString(OrchestrationV2TurnItemJson));
const encodeItem = Schema.encodeSync(Schema.fromJsonString(OrchestrationV2TurnItemJson));

/**
 * Deletes both the legacy thread-wide `expired-output:<threadId>` row and all per-provider-thread
 * `expired-output:<threadId>:<providerThreadId>` watermark rows on thread purge.
 */
export const forkDeleteExpiredOutputMarks = (
  sql: SqlClient.SqlClient,
  base: string,
  extraWhere?: Statement.Fragment,
) => {
  const prefixStart = `${base}:`;
  const prefixEnd = `${base};`;
  const match = sql`(projection_name = ${base} OR (projection_name >= ${prefixStart} AND projection_name < ${prefixEnd}))`;
  return extraWhere === undefined
    ? sql`DELETE FROM orchestration_v2_projection_metadata WHERE ${match}`
    : sql`DELETE FROM orchestration_v2_projection_metadata WHERE ${match} AND ${extraWhere}`;
};

/**
 * Expires compacted tool output using per-(thread_id, provider_thread_id) watermarks and
 * (ordinal, turn_item_id) keyset pagination so provider-thread switches, late-finishing
 * commands covered by a subsequent compaction, and ordinal ties never leak unexpired outputs.
 */
export const forkMakeExpireCompactedOutput =
  (
    sql: SqlClient.SqlClient,
    expiredOutputMarkPrefix: string,
    protectedThread: Statement.Fragment,
    unread: Statement.Fragment,
  ) =>
  (now: DateTime.Utc, betweenPages: Effect.Effect<void>) =>
    forkExpireCompactedOutput(
      sql,
      expiredOutputMarkPrefix,
      protectedThread,
      unread,
      now,
      betweenPages,
    );

export const forkExpireCompactedOutput = Effect.fnUntraced(function* (
  sql: SqlClient.SqlClient,
  expiredOutputMarkPrefix: string,
  protectedThread: Statement.Fragment,
  unread: Statement.Fragment,
  now: DateTime.Utc,
  betweenPages: Effect.Effect<void>,
) {
  const cutoff = DateTime.formatIso(DateTime.subtract(now, { days: COMPACTED_OUTPUT_DAYS }));
  const oldCompaction = sql`
    compaction.type = 'compaction' AND compaction.status = 'completed'
    AND compaction.updated_at <= ${cutoff}
    AND NOT EXISTS (
      SELECT 1 FROM orchestration_v2_projection_runs AS run
      WHERE run.run_id = compaction.run_id AND run.status = 'rolled_back'
    )`;
  const compactedPast = sql`EXISTS (
    SELECT 1 FROM orchestration_v2_projection_turn_items AS compaction
      INDEXED BY orchestration_v2_projection_turn_items_thread_type_idx
    WHERE compaction.thread_id = item.thread_id AND ${oldCompaction}
      AND compaction.provider_thread_id IS item.provider_thread_id
      AND compaction.ordinal > item.ordinal
      AND compaction.updated_at >= item.updated_at
  )`;

  const scopes = yield* sql<{
    readonly thread_id: string;
    readonly provider_thread_id: string | null;
    readonly after: number;
    readonly before: number;
  }>`
    SELECT * FROM (
      SELECT thread.thread_id,
        compaction.provider_thread_id,
        COALESCE((
          SELECT last_sequence FROM orchestration_v2_projection_metadata
          WHERE projection_name = ${expiredOutputMarkPrefix} || thread.thread_id || ':' || COALESCE(compaction.provider_thread_id, '')
        ), -1) AS after,
        MAX(compaction.ordinal) AS before
      FROM orchestration_v2_projection_threads AS thread
      JOIN orchestration_v2_projection_turn_items AS compaction
        INDEXED BY orchestration_v2_projection_turn_items_thread_type_idx
        ON compaction.thread_id = thread.thread_id
      WHERE thread.deleted_at IS NULL AND NOT ${protectedThread}
        AND ${oldCompaction}
      GROUP BY thread.thread_id, compaction.provider_thread_id
    ) WHERE before > after
  `.pipe(NodeSqliteClient.readOnly);

  let expired = 0;
  for (const { thread_id: threadId, provider_thread_id: providerThreadId, before } of scopes) {
    yield* betweenPages;
    const markName = `${expiredOutputMarkPrefix}${threadId}:${providerThreadId ?? ""}`;
    const mark = (ordinal: number) => sql`
      INSERT INTO orchestration_v2_projection_metadata (
        projection_name, schema_version, last_sequence, updated_at
      ) VALUES (
        ${markName}, ${ORCHESTRATION_V2_PROJECTION_SCHEMA_VERSION},
        ${ordinal}, ${DateTime.formatIso(now)}
      )
      ON CONFLICT (projection_name) DO UPDATE SET
        last_sequence = excluded.last_sequence, updated_at = excluded.updated_at
    `;

    // Start from (-1, "") whenever a newer compaction ages out for this provider thread so any
    // earlier late-finishing command (whose updated_at exceeded the prior compaction) is caught;
    // already-expired rows produce identical payload_json and emit zero writes.
    let cursorOrdinal = -1;
    let cursorTurnItemId = "";
    for (;;) {
      const rows = yield* sql<{
        readonly row_id: number;
        readonly ordinal: number;
        readonly turn_item_id: string;
        readonly payload_json: string;
      }>`
        SELECT rowid AS row_id, ordinal, turn_item_id, payload_json
        FROM orchestration_v2_projection_turn_items AS item
          INDEXED BY orchestration_v2_projection_turn_items_window_ordinal_idx
        WHERE thread_id = ${threadId}
          AND (ordinal > ${cursorOrdinal} OR (ordinal = ${cursorOrdinal} AND turn_item_id > ${cursorTurnItemId}))
          AND ordinal < ${before}
          AND provider_thread_id IS ${providerThreadId}
          AND inline_work_output >= 0
          AND type IN ('command_execution', 'dynamic_tool')
          AND octet_length(payload_json) > ${MIN_EXPIRED_ITEM_BYTES} AND ${unread}
          AND ${compactedPast}
        ORDER BY ordinal, turn_item_id LIMIT ${OUTPUT_PAGE_SIZE}
      `.pipe(NodeSqliteClient.readOnly);

      const updates = rows.flatMap((row) => {
        const item = decodeItem(row.payload_json);
        if (item._tag === "None") return [];
        if (item.value.type !== "command_execution" && item.value.type !== "dynamic_tool")
          return [];
        const payload = encodeItem(expireToolItemOutput(item.value));
        if (payload === row.payload_json) return [];
        return [
          sql`
          UPDATE orchestration_v2_projection_turn_items AS item SET payload_json = ${payload}
          WHERE item.rowid = ${row.row_id} AND item.thread_id = ${threadId}
            AND item.payload_json = ${row.payload_json} AND ${compactedPast}
            AND EXISTS (
              SELECT 1 FROM orchestration_v2_projection_threads AS thread
              WHERE thread.thread_id = item.thread_id AND NOT ${protectedThread}
            )
        `,
        ];
      });
      const done = rows.length < OUTPUT_PAGE_SIZE;
      const last = rows.at(-1);
      if (last !== undefined) {
        cursorOrdinal = last.ordinal;
        cursorTurnItemId = last.turn_item_id;
      }
      if (updates.length > 0 || done) {
        yield* sql.batch([...updates, ...(done ? [mark(before)] : [])]).pipe(sql.withTransaction);
      }
      expired += updates.length;
      yield* Effect.yieldNow;
      yield* betweenPages;
      if (done) break;
    }
  }
  return expired;
});
