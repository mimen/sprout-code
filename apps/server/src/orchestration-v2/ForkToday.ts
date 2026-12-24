import type { ThreadId } from "@t3tools/contracts/baseSchemas";
import type { ForkInboxRow } from "@t3tools/contracts/forkInboxList";
import type { ForkTodayIssue, ForkTodayRow } from "@t3tools/contracts/forkToday";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as SqlClient from "effect/sql/SqlClient";

export function isToday(page: Pick<ForkTodayIssue, "day" | "timeZone">, now: DateTime.Utc) {
  const zone = DateTime.zoneMakeNamed(page.timeZone);
  return (
    Option.isSome(zone) &&
    DateTime.formatIsoZoned(DateTime.setZone(now, zone.value)).slice(0, 10) === page.day
  );
}

export type TodayPublication = ForkTodayIssue & { threadId: ThreadId; botId: string };

/** Never infer an answer from disappearance. History is paged and might not contain a linked item. */
export const readToday = Effect.fn("ForkInboxIndex.readToday")(function* (
  sql: SqlClient.SqlClient,
  page: TodayPublication,
  rows: readonly ForkInboxRow[],
  resolved: ReadonlyMap<string, ReadonlySet<string>>,
) {
  const absent = page.lines
    .flatMap((line) => line.links)
    .filter(
      ({ threadId, key }) =>
        !rows.some(
          (row) =>
            row.threadId === threadId &&
            (row.key === key || row.itemId === key || row.talk?.id === key),
        ),
    );
  const closed = absent.filter(({ threadId, key }) => resolved.get(threadId)?.has(key));
  const threadIds = [
    ...new Set(absent.filter((link) => !closed.includes(link)).map((link) => link.threadId)),
  ];
  if (threadIds.length) {
    const ended = yield* sql<{
      threadId: string;
      id: string;
      itemId: string | null;
      talkId: string | null;
    }>`
      SELECT i.thread_id AS "threadId",
        coalesce(json_extract(i.payload_json, '$.requestId'),i.turn_item_id) AS id,
        json_extract(i.payload_json, '$.questions[0].forkReportItemId') AS "itemId",
        json_extract(i.payload_json, '$.forkTalk.id') AS "talkId"
      FROM orchestration_v2_projection_turn_items i
      WHERE ${sql.in("i.thread_id", threadIds)} AND i.updated_at >= ${page.at}
        AND i.type IN ('user_input_request','comma_draft','secret_request')
        AND NOT EXISTS (SELECT 1 FROM orchestration_v2_projection_runs run
          WHERE run.run_id = i.run_id AND run.status = 'rolled_back')
        AND (json_extract(i.payload_json, '$.forkSettledAs') IS NOT NULL
          OR (i.type = 'user_input_request' AND i.status = 'completed'
              AND json_extract(i.payload_json, '$.forkReopenedAs') IS NULL)
          OR (i.type = 'comma_draft' AND json_extract(i.payload_json, '$.draftStatus') IN ('sent','discarded'))
          OR (i.type = 'secret_request' AND json_extract(i.payload_json, '$.secretStatus') = 'saved'))`;
    for (const link of absent) {
      if (
        !closed.includes(link) &&
        ended.some(
          (row) =>
            row.threadId === link.threadId && [row.id, row.itemId, row.talkId].includes(link.key),
        )
      )
        closed.push(link);
    }
  }
  return { ...page, closed } satisfies ForkTodayRow;
});
