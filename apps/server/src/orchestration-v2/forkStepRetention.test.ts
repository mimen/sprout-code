import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, it } from "@effect/vitest";
import { ProviderThreadId, RunId, ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { ProviderDriverKind } from "@t3tools/contracts/providerInstance";
import {
  OrchestrationV2TurnItemJson,
  type OrchestrationV2TurnItem,
} from "@t3tools/contracts/orchestrationV2";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import * as TestClock from "effect/testing/TestClock";

import * as Sqlite from "../persistence/Sqlite.ts";
import * as ProjectionMaintenance from "./ProjectionMaintenance.ts";
import * as ProjectionStore from "./ProjectionStore.ts";
import { expiredOutputMark, makeStepRetention } from "./StepRetention.ts";

const encodeItem = Schema.encodeSync(Schema.fromJsonString(OrchestrationV2TurnItemJson));

const layerTest = ProjectionMaintenance.layer.pipe(
  Layer.provideMerge(ProjectionStore.layer),
  Layer.provideMerge(NodeCrypto.layer),
  Layer.provideMerge(Sqlite.layerMemory),
);

it.effect(
  "expires compacted output independently per provider thread, catches late-finishing commands on later compactions, and cleans marks on purge",
  () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const retention = makeStepRetention(sql);
      const maintenance = yield* ProjectionMaintenance.ProjectionMaintenanceV2;
      const t0 = DateTime.makeUnsafe("2026-12-01T00:00:00.000Z");
      yield* TestClock.setTime(DateTime.toEpochMillis(t0));

      const threadId = ThreadId.make("thread:multi-pt-compaction");
      const ptA = ProviderThreadId.make("pt:A");
      const ptB = ProviderThreadId.make("pt:B");
      const runId = RunId.make("run:1");
      const bigLog = `${"line\n".repeat(4_000)}exit 0`;

      yield* sql`
        INSERT INTO orchestration_v2_projection_threads (
          thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
          created_at, updated_at, payload_json
        ) VALUES (
          ${threadId}, 'project:1', 'Multi PT', 'claudeAgent', 'full-access', 'default',
          ${DateTime.formatIso(t0)}, ${DateTime.formatIso(t0)},
          ${JSON.stringify({ id: threadId, projectId: "project:1", title: "Multi PT", lineage: {} })}
        )
      `;
      yield* sql`
        INSERT INTO orchestration_v2_projection_runs (
          run_id, thread_id, ordinal, status, provider, requested_at, payload_json
        ) VALUES (
          ${runId}, ${threadId}, 1, 'completed', 'claudeAgent', ${DateTime.formatIso(t0)}, '{}'
        )
      `;

      const insertItem = (
        id: string,
        ordinal: number,
        providerThreadId: ProviderThreadId,
        type: "command_execution" | "compaction",
        updatedAt: DateTime.Utc,
        output?: string,
      ) => {
        const base = {
          id: TurnItemId.make(id),
          threadId,
          runId,
          nodeId: null,
          providerThreadId,
          providerTurnId: null,
          nativeItemRef: null,
          parentItemId: null,
          ordinal,
          status: "completed" as const,
          title: null,
          startedAt: t0,
          updatedAt,
          completedAt: updatedAt,
        };
        const item: OrchestrationV2TurnItem =
          type === "command_execution"
            ? {
                ...base,
                type: "command_execution",
                input: "make",
                output: output ?? bigLog,
              }
            : {
                ...base,
                type: "compaction",
                driver: ProviderDriverKind.make("claudeAgent"),
              };
        return sql`
          INSERT INTO orchestration_v2_projection_turn_items (
            turn_item_id, thread_id, run_id, provider_thread_id, ordinal, type, status,
            updated_at, payload_json, inline_work_output
          ) VALUES (
            ${id}, ${threadId}, ${runId}, ${providerThreadId}, ${ordinal}, ${type}, 'completed',
            ${DateTime.formatIso(updatedAt)}, ${encodeItem(item)}, 0
          )
        `;
      };

      // pt:A has a large command at ordinal 2 (before pt:B's compaction at ordinal 6).
      yield* insertItem("cmd-a", 2, ptA, "command_execution", t0);
      // pt:B has a late-finishing command at ordinal 5 (updated 1m AFTER compaction 1 at ordinal 6).
      yield* insertItem(
        "cmd-b-late",
        5,
        ptB,
        "command_execution",
        DateTime.add(t0, { minutes: 1 }),
      );
      yield* insertItem("compaction-b1", 6, ptB, "compaction", t0);

      // Two days later: compaction-b1 ages out. Neither cmd-a (other provider thread) nor cmd-b-late (finished after) shrinks.
      const day3 = DateTime.add(t0, { days: 3 });
      assert.strictEqual(yield* retention.expireCompactedOutput(day3, Effect.void), 0);

      // Now pt:A compacts at ordinal 8, and pt:B compacts again at ordinal 10 (after cmd-b-late finished).
      yield* insertItem("compaction-a1", 8, ptA, "compaction", day3);
      yield* insertItem("compaction-b2", 10, ptB, "compaction", day3);

      // Two days later: both cmd-a (on pt:A) and cmd-b-late (on pt:B, previously skipped) MUST shrink!
      const day6 = DateTime.add(day3, { days: 3 });
      assert.strictEqual(yield* retention.expireCompactedOutput(day6, Effect.void), 2);

      // Verify both per-provider-thread watermark rows exist, then purge the deleted thread and verify both are removed.
      const marksBefore = yield* sql<{ readonly name: string }>`
        SELECT projection_name AS name FROM orchestration_v2_projection_metadata
        WHERE projection_name LIKE ${`${expiredOutputMark(threadId)}%`}
      `;
      assert.strictEqual(marksBefore.length, 2);

      yield* sql`
        UPDATE orchestration_v2_projection_threads
        SET deleted_at = ${DateTime.formatIso(day6)}
        WHERE thread_id = ${threadId}
      `;
      yield* maintenance.purgeDeletedThread(threadId);

      const marksAfter = yield* sql<{ readonly name: string }>`
        SELECT projection_name AS name FROM orchestration_v2_projection_metadata
        WHERE projection_name LIKE ${`${expiredOutputMark(threadId)}%`}
      `;
      assert.strictEqual(marksAfter.length, 0);
    }).pipe(Effect.provide(layerTest)),
);
