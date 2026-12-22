import { assert, it } from "@effect/vitest";
import {
  type ForkBotItem,
  type ForkBotReport,
  forkInboxItemRequestId,
  type OrchestrationV2UserInputQuestion,
  ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

import * as SqlitePersistence from "../persistence/Sqlite.ts";
import { makeForkBotQueue } from "./ForkBotQueue.ts";
import { makeForkInboxIndex } from "./ForkInboxIndex.ts";

const AT = "2026-12-03T10:00:00.000Z";
const item = (id: string, more: Partial<ForkBotItem> = {}): ForkBotItem => ({
  id,
  kind: "decide",
  summary: `Accept ${id}`,
  question: `Accept ${id}?`,
  context: "It arrived **today**.",
  options: [
    { label: "Accept", description: "Reply yes" },
    { label: "Hold", description: "Ask again" },
  ],
  ...more,
});

it.layer(SqlitePersistence.layerMemory)("ForkInboxIndex", (it) => {
  it.effect("lists only what bots ask now, and opens the exact version listed", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const thread = (id: string, state: object, report?: Partial<ForkBotReport>) =>
        sql`
          INSERT INTO orchestration_v2_projection_threads (
            thread_id, project_id, title, default_provider, runtime_mode, interaction_mode,
            created_at, updated_at, archived_at, deleted_at, payload_json
          ) VALUES (${id}, 'project-1', ${id}, 'codex', 'full-access', 'default', ${AT}, ${AT}, NULL,
            NULL, ${JSON.stringify({
              ...state,
              botReport: report && { asks: 0, status: "", due: false, reportedAt: AT, ...report },
            })})`;
      const request = (
        threadId: string,
        id: string,
        question: Partial<OrchestrationV2UserInputQuestion>,
      ) =>
        Effect.all([
          sql`INSERT INTO orchestration_v2_projection_runtime_requests (
              runtime_request_id, thread_id, node_id, kind, status, created_at, payload_json
            ) VALUES (${id}, ${threadId}, ${`node:${id}`}, 'user_input', 'pending', ${AT},
              ${JSON.stringify({ responseCapability: { type: "message" } })})`,
          sql`INSERT INTO orchestration_v2_projection_turn_items (
              turn_item_id, thread_id, node_id, ordinal, type, status, updated_at, payload_json
            ) VALUES (${`item:${id}`}, ${threadId}, ${`node:${id}`}, 1, 'user_input_request',
              'waiting', ${AT}, ${JSON.stringify({
                type: "user_input_request",
                requestId: id,
                questions: [
                  {
                    id: "decision-1",
                    header: "Tent",
                    question: "Accept the tent quote?",
                    options: [],
                    forkRevision: 1,
                    ...question,
                  },
                ],
              })})`,
        ]);
      yield* thread(
        "talent",
        { botId: "talent" },
        {
          items: [
            item("held", { quiet: true, title: "Price the pass", waiting: { who: "Mimi" } }),
            item("asked"),
          ],
          updates: [{ id: "u1", text: "Ana booked Friday", at: AT }],
        },
      );
      yield* thread(
        "talent-helper",
        { botId: "talent", settledOverride: "settled" },
        { items: [item("stale")] },
      );
      yield* thread("mine", { botId: null }, { items: [item("copy")] });
      yield* thread("started", { settledOverride: "settled" });
      yield* request("talent", "fork:inbox:tent:0", {
        forkReportItemId: "asked",
        forkContext: "Long private context.",
        forkReportDue: "2026-12-05",
        forkThreadId: ThreadId.make("started"),
      });
      yield* request("mine", "fork:inbox:mine:0", {});

      const index = yield* makeForkInboxIndex;
      const list = yield* index.list();
      assert.deepStrictEqual(
        list.rows.map(({ title, itemId, reported, due, waiting, startedThreadId }) => ({
          title,
          itemId,
          reported,
          due,
          waiting: waiting?.who,
          startedThreadId,
        })),
        [
          // The thread it was taken into has finished, so it is back in the list.
          {
            title: "Accept the tent quote",
            itemId: "asked",
            reported: undefined,
            due: "2026-12-05",
            waiting: undefined,
            startedThreadId: undefined,
          },
          {
            title: "Price the pass",
            itemId: "held",
            reported: true,
            due: undefined,
            waiting: "Mimi",
            startedThreadId: undefined,
          },
        ],
      );
      assert.deepStrictEqual(
        list.updates.map(({ text, botId }) => [text, botId]),
        [["Ana booked Friday", "talent"]],
      );
      assert.notInclude(JSON.stringify(list), "private context");

      const threadId = ThreadId.make("talent");
      const key = forkInboxItemRequestId(threadId, item("held"));
      assert.strictEqual(list.rows[1]?.key, key);
      const opened = yield* index.item({ threadId, key });
      assert.strictEqual(
        opened.item?.type === "user_input_request" && opened.item.questions[0]?.forkContext,
        "It arrived **today**.",
      );
      const changed = forkInboxItemRequestId(threadId, item("held", { question: "Accept both?" }));
      assert.isNull((yield* index.item({ threadId, key: changed })).item);

      // Phones from before this list keep what they had.
      const { entries } = yield* yield* makeForkBotQueue;
      assert.deepStrictEqual(
        entries.map((entry) => entry.item.id),
        ["asked"],
      );
    }),
  );
});
