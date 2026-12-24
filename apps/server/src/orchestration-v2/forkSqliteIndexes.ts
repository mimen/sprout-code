import * as Effect from "effect/Effect";
import type * as SqlClient from "effect/sql/SqlClient";

/**
 * Fork: idempotent indexes created at SQLite startup (never as numbered upstream migrations)
 * so fork-owned queries avoid full-table scans without colliding with upstream migration IDs.
 */
export const ensureForkProjectionIndexes = Effect.fn("ForkSqliteIndexes.ensure")(function* (
  sql: SqlClient.SqlClient,
) {
  yield* sql`
    CREATE INDEX IF NOT EXISTS fork_runs_provider_instance_status_completed_idx
    ON orchestration_v2_projection_runs(provider_instance_id, status, completed_at)
  `;
});
