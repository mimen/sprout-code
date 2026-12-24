// fork: comma-drafts. The cards that can still change, across every thread.
import { OrchestrationV2TurnItemJson } from "@t3tools/contracts/orchestrationV2";
import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import type * as SqlError from "effect/sql/SqlError";
import type * as Statement from "effect/sql/Statement";

import type { CommaDraftItem } from "./commaDraftStatus.ts";

export class CommaDraftCards extends Context.Service<
  CommaDraftCards,
  {
    /** Open cards for one Comma conversation, oldest first. */
    readonly open: (
      conversationId: string,
    ) => Effect.Effect<ReadonlyArray<CommaDraftItem>, SqlError.SqlError>;
    /** Open cards, and sent ones Comma may still say more about, if the send is newer than `since`. */
    readonly unsettled: (input: {
      readonly since: number;
      readonly threadId?: ThreadId | undefined;
    }) => Effect.Effect<ReadonlyArray<CommaDraftItem>, SqlError.SqlError>;
  }
>()("t3/forkCommaDrafts/CommaDraftCards") {}

const decodeItem = Schema.decodeUnknownOption(Schema.fromJsonString(OrchestrationV2TurnItemJson));

const make = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // Its callers are traced.
  const read = Effect.fnUntraced(function* (filter: Statement.Fragment) {
    // The id range keeps this off every other turn item.
    const rows = yield* sql<{ readonly payload: string }>`
      SELECT i.payload_json AS payload
      FROM orchestration_v2_projection_turn_items i
      JOIN orchestration_v2_projection_threads t ON t.thread_id = i.thread_id
      WHERE i.turn_item_id GLOB 'comma-draft:*' AND i.type = 'comma_draft'
        AND t.archived_at IS NULL AND t.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM orchestration_v2_projection_runs r
          WHERE r.run_id = i.run_id AND r.status = 'rolled_back'
        )
        AND ${filter}
      ORDER BY i.turn_item_id
    `;
    return rows.flatMap(({ payload }) => {
      const item = Option.getOrUndefined(decodeItem(payload));
      return item?.type === "comma_draft" ? [item] : [];
    });
  });
  return CommaDraftCards.of({
    open: Effect.fn("CommaDraftCards.open")((conversationId) =>
      read(sql`json_extract(i.payload_json, '$.draftStatus') = 'open'
        AND json_extract(i.payload_json, '$.conversationId') = ${conversationId}`),
    ),
    unsettled: Effect.fn("CommaDraftCards.unsettled")(({ since, threadId }) =>
      read(sql`(
          json_extract(i.payload_json, '$.draftStatus') = 'open'
          OR (
            json_extract(i.payload_json, '$.draftStatus') = 'sent' AND (
              json_extract(i.payload_json, '$.draftDelivery.state') = 'sending'
              OR (
                json_extract(i.payload_json, '$.draftDelivery.at') > ${since} AND (
                  json_extract(i.payload_json, '$.draftDelivery.state') = 'unknown'
                  OR (
                    json_extract(i.payload_json, '$.draftDelivery.state') = 'sent'
                    AND json_extract(i.payload_json, '$.platform') = 'imessage'
                  )
                )
              )
            )
          )
        ) ${threadId === undefined ? sql`` : sql`AND i.thread_id = ${threadId}`}`),
    ),
  });
});

export const layer = Layer.effect(CommaDraftCards, make);
