import {
  ForkBotReport,
  ForkCommaDraftDelivery,
  type ForkCommaDraftStatus,
  forkBriefingNames,
  forkCommaDraftState,
  type ForkInboxBriefingRow,
  type ForkInboxBriefingsInput,
  type ForkInboxBriefingsResult,
  type ForkInboxHistoryResult,
  type ForkInboxHistoryRow,
  type ForkInboxItemInput,
  type ForkInboxItemResult,
  forkInboxItemRequestId,
  type ForkInboxListResult,
  ForkInboxReadError,
  type ForkInboxRow,
  isForkInboxItemRequest,
  latestForkBriefings,
  OrchestrationV2TurnItemJson,
  OrchestrationV2UserInputQuestion,
  pastForkBriefings,
  ThreadId,
  unreadForkBriefings,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";
import type * as Statement from "effect/sql/Statement";

import { reportItemRequest, withdrawnItemRequest } from "./ForkInboxAct.ts";
import {
  inboxCategory,
  inboxDraftTitle,
  inboxItemTitle,
  inboxQuestionTitle,
} from "./ForkInboxTitles.ts";

/** The most of each source one read takes. What is left out is counted, never dropped in silence. */
const LIMIT = 400;
const HISTORY_LIMIT = 100;
const ANSWER_PREVIEW = 160;

const decodeReport = Schema.decodeUnknownOption(Schema.fromJsonString(ForkBotReport));
const decodeQuestion = Schema.decodeUnknownOption(
  Schema.fromJsonString(OrchestrationV2UserInputQuestion),
);
const decodeDelivery = Schema.decodeUnknownOption(Schema.fromJsonString(ForkCommaDraftDelivery));
const decodeItem = Schema.decodeUnknownEffect(Schema.fromJsonString(OrchestrationV2TurnItemJson));
const decodeStrings = Schema.decodeUnknownOption(
  Schema.fromJsonString(Schema.Array(Schema.String)),
);

const categoryOf = (question: OrchestrationV2UserInputQuestion, title: string) =>
  inboxCategory({
    title,
    category: question.forkFacts?.category,
    task: question.forkTask,
    access: Boolean(question.forkSignInInstanceId || question.forkManualAuth),
    command: Boolean(question.forkPreparedAction),
  });

const awake = (until: string | null | undefined, nowMs: number) =>
  until && Date.parse(until) > nowMs ? { snoozedUntil: until } : {};

interface BotRow {
  readonly threadId: string;
  readonly botId: string;
  readonly report: string;
}
const briefingRows = (
  { threadId, botId, report }: BotRow,
  pick: typeof pastForkBriefings,
): ForkInboxBriefingRow[] =>
  pick(Option.getOrUndefined(decodeReport(report))?.briefings).map((briefing) => ({
    ...briefing,
    threadId: ThreadId.make(threadId),
    botId,
  }));

interface QuestionRow {
  readonly key: string;
  readonly threadId: string;
  readonly botId: string;
  readonly at: string;
  readonly question: string;
}
interface DraftRow {
  readonly key: string;
  readonly threadId: string;
  readonly botId: string;
  readonly at: string | null;
  readonly platform: string;
  readonly recipientName: string | null;
  readonly recipientAddress: string | null;
  readonly subject: string | null;
  readonly title: string | null;
  readonly text: string | null;
  readonly version: number | null;
}

/**
 * Fork: the Inbox. Only bots reach it: an ordinary thread keeps its questions to itself, and a
 * thread that once was a bot still carries a copy of an old report that must never show.
 */
export const makeForkInboxIndex = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const botThread = sql`t.archived_at IS NULL AND t.deleted_at IS NULL
    AND json_extract(t.payload_json, '$.botId') IS NOT NULL`;
  const notRolledBack = sql`NOT EXISTS (
    SELECT 1 FROM orchestration_v2_projection_runs run
    WHERE run.run_id = i.run_id AND run.status = 'rolled_back')`;
  // A line needs the wording. What the person reads and picks from loads with the item.
  const questionLine = sql`json_set(
    json_remove(json_extract(i.payload_json, '$.questions[0]'), '$.forkContext', '$.forkFacts.facts'),
    '$.options', json('[]'))`;
  const draftColumns = sql`
    i.turn_item_id AS key, i.thread_id AS "threadId",
    json_extract(t.payload_json, '$.botId') AS "botId",
    json_extract(i.payload_json, '$.platform') AS platform,
    json_extract(i.payload_json, '$.recipientName') AS "recipientName",
    json_extract(i.payload_json, '$.recipientAddress') AS "recipientAddress",
    json_extract(i.payload_json, '$.subject') AS subject,
    json_extract(i.payload_json, '$.forkTitle') AS title,
    substr(json_extract(i.payload_json, '$.text'), 1, 200) AS text,
    json_extract(i.payload_json, '$.draftUpdatedAt') AS version`;

  const describeDraft = (draft: DraftRow) => ({
    key: draft.key,
    threadId: ThreadId.make(draft.threadId),
    botId: draft.botId,
    type: "draft",
    version: String(draft.version ?? ""),
    title: inboxDraftTitle({
      platform: draft.platform,
      recipientName: draft.recipientName ?? "",
      recipientAddress: draft.recipientAddress ?? "",
      subject: draft.subject,
      title: draft.title,
      text: draft.text,
    }),
    category: "message",
    via: draft.platform,
  });
  const describeQuestion = (row: QuestionRow, question: OrchestrationV2UserInputQuestion) => {
    const title = inboxQuestionTitle(question);
    return {
      key: row.key,
      threadId: ThreadId.make(row.threadId),
      botId: row.botId,
      type: "question",
      version: String(question.forkRevision ?? ""),
      title,
      category: categoryOf(question, title),
    };
  };

  const botReports = (which: Statement.Fragment) => sql<BotRow>`
    SELECT t.thread_id AS "threadId", json_extract(t.payload_json, '$.botId') AS "botId",
      coalesce(json_extract(t.payload_json, '$.botReport'), 'null') AS report
    FROM orchestration_v2_projection_threads t
    WHERE ${botThread} AND ${which}
    ORDER BY json_extract(t.payload_json, '$.settledOverride') IS 'settled',
      json_extract(t.payload_json, '$.botReport.reportedAt') DESC`;

  const list = Effect.fn("ForkInboxIndex.list")(function* () {
    const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
    const [bots, questions, drafts, secrets] = yield* Effect.all([
      // A bot's live thread speaks for it even with nothing to report. A settled helper never does.
      botReports(sql`TRUE`),
      sql<QuestionRow & { readonly reportItemId: string | null }>`
        SELECT r.runtime_request_id AS key, r.thread_id AS "threadId",
          json_extract(t.payload_json, '$.botId') AS "botId", r.created_at AS at,
          ${questionLine} AS question,
          json_extract(i.payload_json, '$.questions[0].forkReportItemId') AS "reportItemId"
        FROM orchestration_v2_projection_runtime_requests r
        JOIN orchestration_v2_projection_threads t ON t.thread_id = r.thread_id
        JOIN orchestration_v2_projection_turn_items i
          ON i.thread_id = r.thread_id AND i.node_id = r.node_id AND i.type = 'user_input_request'
          AND json_extract(i.payload_json, '$.requestId') = r.runtime_request_id
        WHERE r.status = 'pending' AND r.kind = 'user_input' AND ${botThread}
        ORDER BY r.created_at, r.runtime_request_id LIMIT ${LIMIT + 1}`,
      sql<
        DraftRow & { readonly snoozedUntil: string | null; readonly startedThreadId: string | null }
      >`
        SELECT ${draftColumns}, json_extract(i.payload_json, '$.startedAt') AS at,
          json_extract(i.payload_json, '$.forkSnoozedUntil') AS "snoozedUntil",
          json_extract(i.payload_json, '$.forkThreadId') AS "startedThreadId"
        FROM orchestration_v2_projection_turn_items i
        JOIN orchestration_v2_projection_threads t ON t.thread_id = i.thread_id
        WHERE i.turn_item_id GLOB 'comma-draft:*' AND i.type = 'comma_draft' AND ${botThread}
          AND json_extract(i.payload_json, '$.draftStatus') = 'open' AND ${notRolledBack}
        ORDER BY at, i.turn_item_id LIMIT ${LIMIT + 1}`,
      sql<Omit<QuestionRow, "question"> & { readonly label: string }>`
        SELECT i.turn_item_id AS key, i.thread_id AS "threadId",
          json_extract(t.payload_json, '$.botId') AS "botId",
          json_extract(i.payload_json, '$.startedAt') AS at,
          json_extract(i.payload_json, '$.label') AS label
        FROM orchestration_v2_projection_threads t
        -- In this order. Left to choose, SQLite reads every item of every thread, which takes seconds.
        CROSS JOIN orchestration_v2_projection_turn_items i
          ON i.thread_id = t.thread_id AND i.type = 'secret_request' AND i.status = 'waiting'
        CROSS JOIN orchestration_v2_projection_runs run ON run.run_id = i.run_id
        WHERE ${botThread} AND json_extract(i.payload_json, '$.secretStatus') = 'pending'
          AND run.status IN ('preparing', 'starting', 'running', 'waiting')
        ORDER BY at LIMIT ${LIMIT + 1}`,
    ]);

    const rows: Array<ForkInboxRow> = [];
    const updates: Array<ForkInboxListResult["updates"][number]> = [];
    const briefings: Array<ForkInboxBriefingRow> = [];
    const asked = new Set<string>();
    const started = new Set<ThreadId>();
    for (const row of questions.slice(0, LIMIT)) {
      if (row.reportItemId) asked.add(`${row.threadId}\n${row.reportItemId}`);
      const question = Option.getOrUndefined(decodeQuestion(row.question));
      if (!question) continue;
      if (question.forkThreadId) started.add(question.forkThreadId);
      rows.push({
        ...describeQuestion(row, question),
        createdAt: row.at,
        ...(question.forkReportItemId ? { itemId: question.forkReportItemId } : {}),
        ...(question.forkReportDue ? { due: question.forkReportDue } : {}),
        ...(question.forkFacts?.waiting ? { waiting: question.forkFacts.waiting } : {}),
        ...(question.forkFacts?.quick ? { quick: true as const } : {}),
        ...(question.forkThreadId ? { startedThreadId: question.forkThreadId } : {}),
        ...awake(question.forkSnoozedUntil, nowMs),
      });
    }
    const seen = new Set<string>();
    for (const { threadId: id, botId, report } of bots) {
      if (seen.has(botId)) continue;
      seen.add(botId);
      const decoded = Option.getOrUndefined(decodeReport(report));
      const threadId = ThreadId.make(id);
      for (const update of decoded?.updates ?? []) updates.push({ ...update, threadId, botId });
      for (const briefing of unreadForkBriefings(decoded?.briefings))
        briefings.push({ ...briefing, threadId, botId });
      for (const item of decoded?.items ?? []) {
        if (asked.has(`${id}\n${item.id}`)) continue;
        const title = inboxItemTitle(item);
        rows.push({
          key: forkInboxItemRequestId(threadId, item),
          threadId,
          botId,
          type: "question",
          itemId: item.id,
          reported: true,
          title,
          category: inboxCategory({
            title,
            category: item.category,
            task: item.kind === "do",
            access: item.manualAuth,
          }),
          createdAt: item.since ?? decoded!.reportedAt,
          ...(item.due ? { due: item.due } : {}),
          ...(item.waiting ? { waiting: item.waiting } : {}),
          ...(item.quick ? { quick: true as const } : {}),
          ...awake(item.snoozedUntil, nowMs),
        });
      }
    }
    for (const draft of drafts.slice(0, LIMIT)) {
      if (!draft.at) continue;
      const startedThreadId = draft.startedThreadId
        ? ThreadId.make(draft.startedThreadId)
        : undefined;
      if (startedThreadId) started.add(startedThreadId);
      rows.push({
        ...describeDraft(draft),
        createdAt: draft.at,
        ...(startedThreadId ? { startedThreadId } : {}),
        ...awake(draft.snoozedUntil, nowMs),
      });
    }
    for (const secret of secrets.slice(0, LIMIT))
      rows.push({
        key: secret.key,
        threadId: ThreadId.make(secret.threadId),
        botId: secret.botId,
        type: "secret",
        title: `Enter ${secret.label}`,
        category: "access",
        createdAt: secret.at,
      });
    // Once the thread the user took it into is finished, the request is theirs to close again.
    const open = started.size
      ? new Set(
          (yield* sql<{ readonly id: string }>`
            SELECT t.thread_id AS id FROM orchestration_v2_projection_threads t
            WHERE ${sql.in("t.thread_id", [...started])}
              AND t.archived_at IS NULL AND t.deleted_at IS NULL
              AND json_extract(t.payload_json, '$.settledOverride') IS NOT 'settled'`).map(
            ({ id }) => id,
          ),
        )
      : new Set<string>();
    const list: ForkInboxListResult = {
      rows: rows.map(({ startedThreadId, ...row }) =>
        startedThreadId && open.has(startedThreadId) ? { ...row, startedThreadId } : row,
      ),
      updates,
      ...(briefings.length ? { briefings } : {}),
      more: [questions, drafts, secrets].reduce(
        (sum, source) => sum + Math.max(0, source.length - LIMIT),
        0,
      ),
    };
    return list;
  });

  // What the bot said before a picker that carries no context: its messages and `send_to_user`
  // text since the user's last turn or answer.
  const saidBefore = (threadId: ThreadId, ordinal: number) =>
    sql<{ readonly texts: string }>`
      SELECT json_group_array(text) AS texts FROM (
        SELECT CASE c.type
          WHEN 'assistant_message' THEN (
            SELECT json_extract(m.payload_json, '$.text')
            FROM orchestration_v2_projection_messages m
            WHERE m.message_id = json_extract(c.payload_json, '$.messageId'))
          ELSE json_extract(c.payload_json, '$.input.message') END AS text
        FROM orchestration_v2_projection_turn_items c
        WHERE c.thread_id = ${threadId} AND c.ordinal < ${ordinal}
          AND c.ordinal > COALESCE((
            SELECT MAX(b.ordinal) FROM orchestration_v2_projection_turn_items b
            WHERE b.thread_id = ${threadId} AND b.ordinal < ${ordinal}
              AND b.type IN ('user_message', 'user_input_request')), -1)
          AND (c.type = 'assistant_message' OR (c.type = 'dynamic_tool'
            AND json_extract(c.payload_json, '$.toolName') LIKE '%send_to_user'))
        ORDER BY c.ordinal
      ) WHERE text IS NOT NULL AND trim(text) <> ''`.pipe(
      Effect.map((rows) =>
        Option.getOrElse(decodeStrings(rows[0]?.texts ?? "[]"), (): readonly string[] => []),
      ),
    );

  /** What an id a briefing names stands for now: the open version, or else the last one closed. */
  const namedItem = Effect.fn("ForkInboxIndex.namedItem")(function* (
    threadId: ThreadId,
    itemId: string,
    report: ForkBotReport | null | undefined,
  ) {
    const [asked] = yield* sql<{
      readonly key: string;
      readonly status: string;
      readonly closedAt: string | null;
    }>`
      SELECT r.runtime_request_id AS key, r.status AS status,
        json_extract(i.payload_json, '$.completedAt') AS "closedAt"
      FROM orchestration_v2_projection_runtime_requests r
      JOIN orchestration_v2_projection_turn_items i
        ON i.thread_id = r.thread_id AND i.node_id = r.node_id AND i.type = 'user_input_request'
      WHERE r.thread_id = ${threadId} AND r.kind = 'user_input'
        AND json_extract(i.payload_json, '$.questions[0].forkReportItemId') = ${itemId}
      ORDER BY r.status = 'pending' DESC, i.ordinal DESC LIMIT 1`;
    // As in the list: once it is asked, that question speaks for the item.
    if (asked?.status === "pending") return { key: asked.key };
    const reported = report?.items?.find(({ id }) => id === itemId);
    if (reported) return { key: forkInboxItemRequestId(threadId, reported) };
    const withdrawn = report?.withdrawnItems?.find(({ item }) => item.id === itemId);
    // Asked and closed once, then reported again and dropped.
    return withdrawn && (!asked || (asked.closedAt && asked.closedAt < withdrawn.at))
      ? { withdrawn: withdrawnItemRequest(threadId, withdrawn) }
      : { key: asked?.key };
  });

  const item = Effect.fn("ForkInboxIndex.item")(function* (input: typeof ForkInboxItemInput.Type) {
    const { threadId } = input;
    const [bot] = yield* botReports(sql`t.thread_id = ${threadId}`);
    if (!bot) return { item: null } satisfies ForkInboxItemResult;
    const report = Option.getOrUndefined(decodeReport(bot.report));
    const about = (
      question: OrchestrationV2UserInputQuestion | undefined,
      key: string,
    ): Pick<ForkInboxItemResult, "title" | "briefing"> => {
      if (!question) return {};
      const names = { key, itemId: question.forkReportItemId };
      const briefing = report?.briefings?.findLast((entry) => forkBriefingNames(entry, names));
      return {
        title: inboxQuestionTitle(question),
        ...(briefing ? { briefing: { ...briefing, threadId, botId: bot.botId } } : {}),
      };
    };
    const named = report?.briefings?.some(({ requests }) => requests?.includes(input.key))
      ? yield* namedItem(threadId, input.key, report)
      : undefined;
    if (named?.withdrawn)
      return {
        item: named.withdrawn,
        responseCapability: "message",
        ...about(named.withdrawn.questions[0], named.withdrawn.requestId),
      } satisfies ForkInboxItemResult;
    const key = named?.key ?? input.key;
    const [row] = yield* sql<{ readonly payload: string; readonly capability: string | null }>`
      SELECT i.payload_json AS payload,
        json_extract(r.payload_json, '$.responseCapability.type') AS capability
      FROM orchestration_v2_projection_turn_items i
      JOIN orchestration_v2_projection_threads t ON t.thread_id = i.thread_id
      LEFT JOIN orchestration_v2_projection_runtime_requests r
        ON r.thread_id = i.thread_id AND r.node_id = i.node_id
        AND r.runtime_request_id = ${key}
      WHERE i.thread_id = ${threadId} AND ${botThread}
        AND i.type IN ('user_input_request', 'comma_draft', 'secret_request')
        AND (i.turn_item_id = ${key} OR r.runtime_request_id = ${key})
      LIMIT 1`;
    if (row) {
      const found = yield* decodeItem(row.payload);
      const responseCapability =
        row.capability === "live" || row.capability === "message"
          ? row.capability
          : "not_resumable";
      if (found.type !== "user_input_request") return { item: found } satisfies ForkInboxItemResult;
      return {
        item: found,
        responseCapability,
        ...about(found.questions[0], found.requestId),
        ...(found.questions[0]?.forkRevision
          ? {}
          : { context: yield* saidBefore(threadId, found.ordinal) }),
      } satisfies ForkInboxItemResult;
    }
    if (!isForkInboxItemRequest(key)) return { item: null } satisfies ForkInboxItemResult;
    const reported = reportItemRequest({ id: threadId, botReport: report }, key);
    return {
      item: reported?.item ?? null,
      responseCapability: "message",
      ...(reported
        ? { ...about(reported.item.questions[0], key), title: inboxItemTitle(reported.entry) }
        : {}),
    } satisfies ForkInboxItemResult;
  });

  const history = Effect.fn("ForkInboxIndex.history")(function* () {
    const [bots, questions, drafts] = yield* Effect.all([
      botReports(sql`json_type(t.payload_json, '$.botReport.briefings') = 'array'`),
      sql<
        QuestionRow & {
          readonly status: string;
          readonly by: string | null;
          readonly expired: number | null;
          readonly reason: string | null;
          readonly answer: string | null;
        }
      >`
        SELECT r.runtime_request_id AS key, r.thread_id AS "threadId",
          json_extract(t.payload_json, '$.botId') AS "botId",
          json_extract(i.payload_json, '$.completedAt') AS at, i.status AS status,
          ${questionLine} AS question,
          json_extract(i.payload_json, '$.forkResolvedBy') AS by,
          json_extract(i.payload_json, '$.forkExpired') AS expired,
          json_extract(i.payload_json, '$.title') AS reason,
          (SELECT group_concat(atom, ', ')
            FROM json_tree(i.payload_json, '$.questionAnswer.answers') WHERE type = 'text') AS answer
        FROM orchestration_v2_projection_runtime_requests r
        JOIN orchestration_v2_projection_threads t ON t.thread_id = r.thread_id
        JOIN orchestration_v2_projection_turn_items i
          ON i.thread_id = r.thread_id AND i.node_id = r.node_id AND i.type = 'user_input_request'
        WHERE r.runtime_request_id GLOB 'fork:inbox:*' AND r.status <> 'pending' AND ${botThread}
          AND json_extract(i.payload_json, '$.completedAt') IS NOT NULL
        ORDER BY at DESC LIMIT ${HISTORY_LIMIT}`,
      sql<
        DraftRow & {
          readonly draftStatus: ForkCommaDraftStatus;
          readonly delivery: string | null;
          readonly repliedAt: number | null;
        }
      >`
        SELECT ${draftColumns},
          coalesce(json_extract(i.payload_json, '$.completedAt'),
            json_extract(i.payload_json, '$.updatedAt')) AS at,
          json_extract(i.payload_json, '$.draftStatus') AS "draftStatus",
          json_extract(i.payload_json, '$.draftDelivery') AS delivery,
          json_extract(i.payload_json, '$.repliedAt') AS "repliedAt"
        FROM orchestration_v2_projection_turn_items i
        JOIN orchestration_v2_projection_threads t ON t.thread_id = i.thread_id
        WHERE i.turn_item_id GLOB 'comma-draft:*' AND i.type = 'comma_draft' AND ${botThread}
          -- A replaced draft lives on in the newer one.
          AND json_extract(i.payload_json, '$.draftStatus') IN ('sent', 'discarded')
          AND ${notRolledBack}
        ORDER BY at DESC LIMIT ${HISTORY_LIMIT}`,
    ]);
    const briefings = bots.flatMap((bot) =>
      briefingRows(bot, latestForkBriefings).filter(({ doneAt }) => doneAt !== undefined),
    );
    const rows = [
      ...questions.flatMap((row): ForkInboxHistoryRow[] => {
        const question = Option.getOrUndefined(decodeQuestion(row.question));
        if (!question) return [];
        const answer = row.answer?.trim();
        return [
          {
            ...describeQuestion(row, question),
            outcome: row.expired
              ? "expired"
              : row.status === "cancelled"
                ? row.by === "agent"
                  ? "withdrawn"
                  : "dismissed"
                : question.forkTask
                  ? /^done\b/i.test(answer ?? "")
                    ? "done"
                    : "handed_back"
                  : "answered",
            ...(answer ? { answer: answer.slice(0, ANSWER_PREVIEW) } : {}),
            closedAt: row.at,
          },
        ];
      }),
      ...drafts.flatMap((row): ForkInboxHistoryRow[] =>
        row.at
          ? [
              {
                ...describeDraft(row),
                outcome: forkCommaDraftState({
                  draftStatus: row.draftStatus,
                  draftDelivery: Option.getOrUndefined(decodeDelivery(row.delivery)),
                  ...(row.repliedAt === null ? {} : { repliedAt: row.repliedAt }),
                }),
                closedAt: row.at,
              },
            ]
          : [],
      ),
    ];
    return {
      rows: rows
        .toSorted((left, right) => right.closedAt.localeCompare(left.closedAt))
        .slice(0, HISTORY_LIMIT),
      ...(briefings.length ? { briefings } : {}),
    } satisfies ForkInboxHistoryResult;
  });

  const briefings = Effect.fn("ForkInboxIndex.briefings")(function* ({
    threadId,
  }: typeof ForkInboxBriefingsInput.Type) {
    const [bot] = yield* botReports(sql`t.thread_id = ${threadId}`);
    return {
      briefings: bot ? briefingRows(bot, pastForkBriefings) : [],
    } satisfies ForkInboxBriefingsResult;
  });

  const readable = <A, E>(read: Effect.Effect<A, E>) =>
    read.pipe(
      Effect.tapError((cause) => Effect.logWarning("inbox: read failed", { cause })),
      Effect.mapError(() => new ForkInboxReadError({ message: "Could not read the Inbox." })),
    );
  return {
    list: () => readable(list()),
    item: (
      input: typeof ForkInboxItemInput.Type,
    ): Effect.Effect<ForkInboxItemResult, ForkInboxReadError> => readable(item(input)),
    history: () => readable(history()),
    briefings: (input: typeof ForkInboxBriefingsInput.Type) => readable(briefings(input)),
  };
});
