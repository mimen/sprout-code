import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

import { DEFERRED_WORK_ITEM_TYPES, STEP_NODE_ITEM_TYPES } from "./threadHistoryPaging.ts";
// fork: live-turn-guard
import { forkExpireCompactedOutput } from "./forkStepRetention.ts";

// A subagent's answer is stored in its parent, so its own steps age out first.
const SUBAGENT_IDLE_DAYS = 2;
const THREAD_IDLE_DAYS = 30;

const THREAD_PAGE_SIZE = 500;
// Bounds how long one statement holds the writer; see PURGE_BATCH_SIZE in ProjectionMaintenance.
const STEP_BATCH_SIZE = 50;
const NODE_PAGE_SIZE = 200;

/** Names the row that holds the newest compaction whose earlier output is already gone. */
export const expiredOutputMark = (threadId: string) => `expired-output:${threadId}`;

/** CTE of threads whose history a live run fork, or a fork of it, still shows, or a pending merge-back reads. */
export const shownThreads = (sql: SqlClient.SqlClient) => sql`shown(thread_id) AS (
    SELECT CASE WHEN json_valid(payload_json)
      THEN json_extract(payload_json, '$.forkedFrom.threadId') END
    FROM orchestration_v2_projection_threads
    WHERE deleted_at IS NULL
      AND (CASE WHEN json_valid(payload_json)
        THEN json_extract(payload_json, '$.forkedFrom.type') END) = 'run'
    UNION
    SELECT transfer.source_thread_id
    FROM orchestration_v2_projection_context_transfers AS transfer
    JOIN orchestration_v2_projection_threads AS target
      ON target.thread_id = transfer.target_thread_id
    WHERE transfer.type = 'merge_back' AND transfer.status = 'pending'
      AND target.deleted_at IS NULL
    UNION
    SELECT json_extract(fork.payload_json, '$.forkedFrom.threadId')
    FROM shown
    JOIN orchestration_v2_projection_threads AS fork ON fork.thread_id = shown.thread_id
    WHERE json_extract(fork.payload_json, '$.forkedFrom.type') = 'run'
  )`;

/**
 * Deletes tool calls, their output and reasoning that nobody reads anymore. Messages, answers,
 * failed steps, checkpoints and anything the timeline shows inline stay.
 */
export const makeStepRetention = (sql: SqlClient.SqlClient) => {
  const stepTypes = sql.in(DEFERRED_WORK_ITEM_TYPES);
  // Both rules check this again in their write, since a pass runs for hours beside new forks.
  const protectedThread = sql`(
    -- Restoring files checks a side chat's steps to learn whether it touched them.
    json_extract(thread.payload_json, '$.lineage.sideChat') IS 1
    OR thread.thread_id IN (
      WITH RECURSIVE ${shownThreads(sql)}
      SELECT thread_id FROM shown WHERE thread_id IS NOT NULL
    )
  )`;
  // A provider's own subagent works in turns without a run.
  const working = sql`(
    EXISTS (
      SELECT 1 FROM orchestration_v2_projection_runs AS run
      WHERE run.thread_id = thread.thread_id
        AND run.status IN ('preparing', 'queued', 'starting', 'running', 'waiting')
    )
    OR EXISTS (
      SELECT 1 FROM orchestration_v2_projection_nodes AS root
        INDEXED BY orchestration_v2_projection_nodes_live_idx
      WHERE root.thread_id = thread.thread_id AND root.kind = 'root_turn' AND root.run_id IS NULL
        AND root.status IN ('pending', 'starting', 'running', 'waiting')
    )
  )`;

  // Deleting a thread frees the recording that a preview_recording_stop result names.
  const unread = sql`status IN ('completed', 'interrupted', 'cancelled')
    AND inline_work_output = 0
    AND NOT (type = 'dynamic_tool'
      AND COALESCE(json_extract(payload_json, '$.toolName'), '') LIKE '%preview_recording_stop')`;

  const deleteIdleSteps = Effect.fnUntraced(function* (
    now: DateTime.Utc,
    betweenPages: Effect.Effect<void>,
  ) {
    const idleSince = (days: number) => DateTime.formatIso(DateTime.subtract(now, { days }));
    let deleted = 0;
    for (let cursor = 0; ;) {
      const threads = yield* sql<{
        readonly row_id: number;
        readonly thread_id: string;
        readonly updated_at: string;
        readonly idle: number;
      }>`
        SELECT thread.rowid AS row_id, thread.thread_id, thread.updated_at,
          thread.deleted_at IS NULL
            AND thread.updated_at <= CASE
              WHEN json_extract(thread.payload_json, '$.lineage.relationshipToParent') = 'subagent'
                OR json_type(thread.payload_json, '$.delegatedFrom') = 'object'
              THEN ${idleSince(SUBAGENT_IDLE_DAYS)} ELSE ${idleSince(THREAD_IDLE_DAYS)}
            END
            AND NOT ${protectedThread} AND NOT ${working} AS idle
        FROM orchestration_v2_projection_threads AS thread
        WHERE thread.rowid > ${cursor}
        ORDER BY thread.rowid LIMIT ${THREAD_PAGE_SIZE}
      `.pipe(NodeSqliteClient.readOnly);
      yield* betweenPages;
      for (const thread of threads) {
        if (thread.idle !== 1) continue;
        for (;;) {
          const removed = yield* sql.withTransaction(
            Effect.gen(function* () {
              const rows = yield* sql<{ readonly id: string; readonly node_id: string | null }>`
                DELETE FROM orchestration_v2_projection_turn_items
                WHERE rowid IN (
                  SELECT rowid FROM orchestration_v2_projection_turn_items
                    INDEXED BY orchestration_v2_projection_turn_items_thread_type_idx
                  WHERE thread_id = ${thread.thread_id} AND type IN ${stepTypes} AND ${unread}
                  LIMIT ${STEP_BATCH_SIZE}
                )
                  -- The thread may have woken or been forked since it was read.
                  AND EXISTS (
                    SELECT 1 FROM orchestration_v2_projection_threads AS thread
                    WHERE thread.thread_id = ${thread.thread_id}
                      AND thread.updated_at = ${thread.updated_at}
                      AND NOT ${protectedThread} AND NOT ${working}
                  )
                RETURNING turn_item_id AS id, node_id
              `;
              if (rows.length === 0) return 0;
              yield* sql`
                DELETE FROM orchestration_v2_turn_item_positions
                WHERE thread_id = ${thread.thread_id}
                  AND turn_item_id IN ${sql.in(rows.map((row) => row.id))}
              `;
              yield* sql`
                DELETE FROM orchestration_v2_projection_nodes
                WHERE node_id IN ${sql.in(rows.flatMap((row) => row.node_id ?? []))}
                  AND kind IN ('tool_call', 'reasoning')
              `;
              return rows.length;
            }),
          );
          deleted += removed;
          yield* Effect.yieldNow;
          yield* betweenPages;
          if (removed < STEP_BATCH_SIZE) break;
        }
      }
      const last = threads.at(-1);
      if (last === undefined || threads.length < THREAD_PAGE_SIZE) return deleted;
      cursor = last.row_id;
    }
  });

  // fork: live-turn-guard
  const expireCompactedOutput = (now: DateTime.Utc, betweenPages: Effect.Effect<void>) =>
    forkExpireCompactedOutput(
      sql,
      expiredOutputMark(""),
      protectedThread,
      unread,
      now,
      betweenPages,
    );

  /**
   * A finished step's node repeats its item, so `withStepNodes` in ProjectionStore rebuilds it for
   * clients. A run's node goes only under its last attempt, where the rebuild puts it, and only
   * once the run is over: a steer can still start another attempt of a running one.
   */
  const deleteStepNodes = Effect.fnUntraced(function* (betweenPages: Effect.Effect<void>) {
    const rebuilt = sql`
      node.kind IN ('tool_call', 'assistant_message', 'reasoning')
      AND node.status IN ('completed', 'interrupted', 'failed', 'cancelled', 'rolled_back')
      AND EXISTS (
        SELECT 1 FROM orchestration_v2_projection_turn_items AS item
          INDEXED BY orchestration_v2_projection_turn_items_node_ordinal_idx
        WHERE item.node_id = node.node_id AND item.run_id IS node.run_id
          AND item.status = node.status
          AND item.type IN ${sql.in(STEP_NODE_ITEM_TYPES)}
      )
      AND (node.run_id IS NULL OR (
        EXISTS (
          SELECT 1 FROM orchestration_v2_projection_runs AS run
          WHERE run.run_id = node.run_id
            AND run.status IN ('completed', 'interrupted', 'failed', 'cancelled', 'rolled_back')
        )
        AND node.root_node_id = (
          SELECT root_node_id FROM orchestration_v2_projection_run_attempts AS attempt
          WHERE attempt.run_id = node.run_id
          ORDER BY attempt.attempt_ordinal DESC LIMIT 1
        )
      ))`;
    let deleted = 0;
    for (let cursor = Number.MAX_SAFE_INTEGER; ;) {
      const nodes = yield* sql<{
        readonly row_id: number;
        readonly node_id: string;
        readonly rebuilt: number;
      }>`
        SELECT node.rowid AS row_id, node.node_id, ${rebuilt} AS rebuilt
        FROM orchestration_v2_projection_nodes AS node
        WHERE node.rowid < ${cursor}
        ORDER BY node.rowid DESC LIMIT ${NODE_PAGE_SIZE}
      `.pipe(NodeSqliteClient.readOnly);
      const nodeIds = nodes.filter((node) => node.rebuilt === 1).map((node) => node.node_id);
      yield* Effect.yieldNow;
      if (nodeIds.length > 0) {
        // Other writes ran since the read, and a new node can hold a deleted one's rowid.
        const rows = yield* sql`
          DELETE FROM orchestration_v2_projection_nodes AS node
          WHERE node.node_id IN ${sql.in(nodeIds)} AND ${rebuilt}
          RETURNING 1
        `;
        deleted += rows.length;
        yield* Effect.yieldNow;
      }
      yield* betweenPages;
      const last = nodes.at(-1);
      if (last === undefined || nodes.length < NODE_PAGE_SIZE) return deleted;
      cursor = last.row_id;
    }
  });

  return { deleteIdleSteps, expireCompactedOutput, deleteStepNodes };
};
