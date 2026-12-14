import { assert, it } from "@effect/vitest";
import {
  CommandId,
  ProviderInstanceId,
  TurnItemId,
  forkBotResolution,
  forkInboxRequestId,
  type ForkInboxCommand,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as DateTime from "effect/DateTime";
import * as Stream from "effect/Stream";
import { inboxRequestIds } from "../ForkInbox.ts";
import { waitForInboxSignIn } from "../../provider/ForkInboxSignIn.ts";
import { Provider, Story, Thread } from "./Story.ts";
import { projectionOf, type CommandBuilder } from "./ThreadCommands.ts";

const story = Story.make({ name: "fork-inbox", continueThreadsAfterServerUpdate: false });

const threadId = Thread.ref("inbox");
const question = {
  question: "Which version?",
  header: "Mix",
  context: "Compare **both** versions.",
  options: [],
};
const command = (id: CommandId, change: ForkInboxCommand["change"]): CommandBuilder => ({
  _tag: "CommandBuilder",
  threadId,
  label: id,
  build: (ctx, tid) =>
    Effect.gen(function* () {
      const p = yield* projectionOf(ctx.orchestrator, tid);
      return {
        type: "fork.inbox.record" as const,
        threadId: tid,
        commandId: id,
        session: p.providerSessions[0]!.id,
        change,
      };
    }),
});
it.effect(
  "reordered and partial retries preserve a resolved question and the original open request",
  () => {
    const pair = {
      type: "ask" as const,
      clientRequestId: "pair",
      questions: [question, { ...question, header: "Photo" }],
    };
    const pairId = CommandId.make("pair");

    const [first, second] = inboxRequestIds(threadId, pairId, pair);
    return story(
      Story.runningTurn(threadId, "Prepare a mix"),
      Story.when(command(pairId, pair)),
      Story.when(Thread.respond(threadId, first!, { answers: { "decision-1": "Original" } })),
      Story.call(Provider.steerTurn, { threadId }),
      Story.succeed(Provider.steerTurn),
      Story.when(
        command(CommandId.make("pair-retry"), { ...pair, questions: pair.questions.toReversed() }),
      ),
      Story.when(command(CommandId.make("partial"), { ...pair, questions: [question] })),
      Story.projection(threadId, (p) => {
        assert.lengthOf(p.runtimeRequests, 2);
        assert.deepEqual(
          p.runtimeRequests.filter((r) => r.status === "pending").map((r) => r.id),
          [second],
        );
        assert.lengthOf(
          p.messages.filter((m) => m.id === "async-answer:" + first),
          1,
        );
      }),
    );
  },
);

it.effect(
  "keeps a revised task distinct from sign-in and delivers a reply without claiming completion",
  () => {
    const askId = CommandId.make("sleeve");
    const requestId = forkInboxRequestId(askId, 0);
    const task = { ...question, header: "Sleeve", question: "Check the proof.", task: true };
    const revised = { ...question, header: task.header, question: "Check the blue proof." };
    const update = { type: "update" as const, requestId, revision: 1 };
    const reply = "Which printer has the proof?";
    return story(
      Story.runningTurn(threadId, "Prepare the sleeve"),
      Story.when(
        command(CommandId.make("invalid-task"), {
          type: "ask",
          questions: [question, { ...task, options: [{ label: "Done", description: "Done" }] }],
        }),
      ),
      Story.rejected("OrchestratorDispatchError", /empty options/i),
      Story.when(command(askId, { type: "ask", questions: [task] })),
      Story.when(
        command(CommandId.make("invalid-sign-in"), {
          ...update,
          replacement: { ...revised, signInInstanceId: ProviderInstanceId.make("demo") },
        }),
      ),
      Story.rejected("OrchestratorDispatchError", /sign-in/i),
      Story.when(command(CommandId.make("revise-task"), { ...update, replacement: revised })),
      Story.projection(threadId, (p) => {
        assert.lengthOf(p.runtimeRequests, 1);
        const item = p.turnItems.find((i) => i.type === "user_input_request");
        assert.ok(item?.type === "user_input_request");
        assert.isTrue(item.forkPriorQuestions?.[0]?.forkTask);
        assert.isTrue(item.questions[0]?.forkTask);
        assert.isTrue(item.questions[0]?.allowCustomAnswer);
      }),
      Story.emit(Provider.turnCompleted(threadId)),
      Story.when(Thread.respond(threadId, requestId, { answers: { "decision-2": reply } })),
      Story.turnStarts(
        threadId,
        `[Task reply · Sleeve · v2 · ${requestId}]\n${revised.question}\n${reply}`,
      ),
    );
  },
);

it.effect.each(["command_execution", "file_change"] as const)(
  "links an answer once to successful later work without copying private contents (%s)",
  (kind) => {
    const selected = kind === "command_execution" ? "verified" : "edit";
    const other = kind === "command_execution" ? "edit" : "verified";
    const askId = CommandId.make("ask-version");
    const requestId = forkInboxRequestId(askId, 0);
    const summary = "Checked the selected mix.";
    const link = (id: string, revision = 1) =>
      Story.when(
        command(CommandId.make(`link-${id}-${revision}`), {
          type: "update",
          requestId,
          revision,
          work: { itemId: TurnItemId.make(id), summary },
        }),
      );
    const check = (id: string, exitCode = 0) =>
      Story.emit(
        Provider.turnItem(threadId, {
          id,
          type: "command_execution",
          status: "completed",
          input: "private command",
          output: "private output",
          exitCode,
        }),
      );
    return story(
      Story.runningTurn(threadId, "Prepare a mix"),
      Story.when(command(askId, { type: "ask", questions: [question] })),
      check("early"),
      Story.advance("1 second"),
      Story.when(Thread.respond(threadId, requestId, { answers: { "decision-1": "Original" } })),
      Story.call(Provider.steerTurn, { threadId }),
      Story.succeed(Provider.steerTurn),
      Story.emit(Provider.steerUpdated(threadId, { status: "pending" })),
      Story.emit(Provider.steerUpdated(threadId, { status: "completed" })),
      check("simultaneous"),
      link("simultaneous"),
      Story.rejected("OrchestratorDispatchError", /completed work/i),
      Story.advance("1 second"),
      link("early"),
      Story.rejected("OrchestratorDispatchError", /completed work/i),
      check("failed", 1),
      link("failed"),
      Story.rejected("OrchestratorDispatchError", /completed work/i),
      check("previous"),
      Story.emit(Provider.turnCompleted(threadId)),
      Story.when(Thread.send(threadId, "Check the mix")),
      Story.turnStarts(threadId, "Check the mix"),
      link("previous"),
      Story.rejected("OrchestratorDispatchError", /completed work/i),
      check("verified"),
      Story.emit(
        Provider.turnItem(threadId, {
          id: "edit",
          type: "file_change",
          status: "completed",
          fileName: "credits.txt",
          diffStr: "private diff",
        }),
      ),
      link(selected, 2),
      Story.rejected("OrchestratorDispatchError", /revision/i),
      link(selected),
      link(other),
      Story.rejected("OrchestratorDispatchError", /once/i),
      Story.emit(Provider.turnCompleted(threadId)),
      Story.reconcile("shutdown"),
      Story.reconcile("startup"),
      Story.projection(threadId, (p) => {
        const item = p.turnItems.find(
          (i) => i.type === "user_input_request" && i.requestId === requestId,
        );
        const work = p.turnItems.find((i) => i.id === selected);
        assert.ok(item?.type === "user_input_request" && work?.completedAt);
        assert.equal(item.questionAnswer?.answers["decision-1"], "Original");
        assert.ok(work.runId && p.providerThreads[0]);
        assert.deepEqual(item.forkWork, {
          itemId: work.id,
          runId: work.runId,
          kind,
          at: DateTime.formatIso(work.completedAt),
          driver: p.providerThreads[0].driver,
          summary,
        });
        assert.lengthOf(
          p.messages.filter((m) => m.id === "async-answer:" + requestId),
          1,
        );
      }),
    );
  },
);

it.effect.each(["active", "unread", "recovered"] as const)(
  "delivers an Inbox answer once and rejects a competing submission (%s turn)",
  (delivery) => {
    const askId = CommandId.make("ask-four");
    const ask = command(askId, {
      type: "ask",
      questions: [
        question,
        { ...question, header: "Timing" },
        { ...question, header: "Intro" },
        {
          ...question,
          header: "Sign in",
          question: "Connect demo?",
          signInInstanceId: ProviderInstanceId.make("demo"),
        },
      ],
    });
    const third = forkInboxRequestId(askId, 2);
    const snooze = (snoozedUntil: string | null, revision = 1): CommandBuilder => ({
      _tag: "CommandBuilder",
      threadId,
      label: "snooze",
      build: (ctx, tid) =>
        Effect.succeed({
          type: "thread.user-input.snooze",
          commandId: ctx.nextCommandId("snooze"),
          threadId: tid,
          requestId: third,
          revision,
          snoozedUntil,
        }),
    });
    const verified: CommandBuilder = {
      _tag: "CommandBuilder",
      label: "provider confirms sign-in",
      threadId,
      build: (_, tid) =>
        Effect.gen(function* () {
          const state = {
            instanceId: ProviderInstanceId.make("demo"),
            flowId: "flow",
            authorizationUrl: null,
            expiresAt: null,
            message: null,
            phase: "waiting" as const,
          };
          const response = yield* waitForInboxSignIn(
            { threadId: tid, requestId: forkInboxRequestId(askId, 3), questionId: "decision-1" },
            state,
            Stream.make({ ...state, phase: "succeeded" as const }),
          ).pipe(Effect.orDie);
          assert.ok(response);
          return response;
        }),
    };
    const until = "2038-01-01T00:00:00.000Z";
    const checkWake = (expected: string | null | undefined) =>
      Story.projection(threadId, (p) => {
        const item = p.turnItems.find(
          (i) => i.type === "user_input_request" && i.requestId === third,
        );
        assert.ok(item?.type === "user_input_request");
        assert.equal(item.questions[0]?.forkSnoozedUntil, expected);
      });
    const open = (...indices: number[]) =>
      Story.projection(threadId, (projection) => {
        const ids = indices.map((i) => forkInboxRequestId(askId, i)).toSorted();
        assert.deepEqual(
          projection.runtimeRequests
            .filter((r) => r.status === "pending")
            .map((r) => r.id)
            .toSorted(),
          ids,
        );
        assert.deepEqual(
          projection.visibleTurnItems
            .flatMap(({ item }) =>
              item.type === "user_input_request" && item.status === "waiting"
                ? [item.requestId]
                : [],
            )
            .toSorted(),
          ids,
        );
      });
    let beforeRevision = 0;
    return story(
      Story.runningTurn(threadId, "Prepare a mix"),
      Story.when(ask),
      Story.when(ask),
      open(0, 1, 2, 3),
      Story.when(
        Thread.respond(threadId, forkInboxRequestId(askId, 3), {
          answers: { "decision-1": "Signed in to demo." },
        }),
      ),
      Story.rejected("OrchestratorDispatchError", /sign-in/i),
      open(0, 1, 2, 3),
      Story.when(snooze(until)),
      checkWake(until),
      open(0, 1, 2, 3),
      Story.when(snooze(null)),
      checkWake(null),
      Story.when(snooze(until)),
      Story.when(Thread.steer(threadId, "Also check the track lengths.")),
      Story.call(Provider.steerTurn, { threadId }),
      Story.succeed(Provider.steerTurn),
      Story.emit(Provider.steerUpdated(threadId, { status: "pending" })),
      Story.emit(Provider.steerUpdated(threadId, { status: "completed" })),
      Story.runs(threadId, ["running"]),
      Story.shell(threadId, (shell) => {
        assert.equal(shell.pendingRuntimeRequest?.kind, "user_input");
        assert.equal(shell.pendingRuntimeRequest?.blocking, false);
        beforeRevision = DateTime.toEpochMillis(shell.updatedAt);
      }),
      Story.advance("100 millis"),
      Story.when(
        command(CommandId.make("revise"), {
          type: "update",
          requestId: third,
          revision: 1,
          replacement: { ...question, question: "Which intro?" },
        }),
      ),
      Story.shell(threadId, (shell) =>
        assert.isAbove(DateTime.toEpochMillis(shell.updatedAt), beforeRevision),
      ),
      checkWake(undefined),
      Story.when(snooze(until)),
      Story.rejected("OrchestratorDispatchError", /revision/i),
      Story.when(Thread.respond(threadId, third, { decision: "cancel" })),
      Story.rejected("OrchestratorDispatchError", /revision/i),
      Story.when(Thread.respond(threadId, third, { answers: { "decision-1": "First" } })),
      Story.rejected("OrchestratorDispatchError", /answer|question/i),
      Story.when(
        command(CommandId.make("withdraw"), {
          type: "update",
          requestId: forkInboxRequestId(askId, 0),
          revision: 1,
          withdrawReason: "Found the original.",
        }),
      ),
      open(1, 2, 3),
      ...(delivery !== "recovered"
        ? [
            Story.when(Thread.respond(threadId, third, { answers: { "decision-2": "Second" } })),
            Story.call(Provider.steerTurn, { threadId }),
            Story.succeed(Provider.steerTurn),
            Story.emit(Provider.steerUpdated(threadId, { status: "pending" })),
            ...(delivery === "active"
              ? [Story.emit(Provider.steerUpdated(threadId, { status: "completed" }))]
              : []),
            Story.runs(threadId, ["running"]),
          ]
        : [
            Story.emit(Provider.turnCompleted(threadId)),
            Story.reconcile("shutdown"),
            Story.reconcile("startup"),
            Story.projection(threadId, (p) =>
              assert.lengthOf(
                p.runtimeRequests.filter((r) => r.status === "pending"),
                3,
              ),
            ),
            Story.when(Thread.respond(threadId, third, { answers: { "decision-2": "Second" } })),
            Story.turnStarts(
              threadId,
              `[Inbox answer · Mix · v2 · ${third}]\nWhich intro?\nSecond`,
            ),
          ]),
      Story.when(Thread.respond(threadId, third, { answers: { "decision-2": "Other device" } })),
      Story.rejected("OrchestratorDispatchError", /resolved/i),
      Story.emit(Provider.turnCompleted(threadId)),
      ...(delivery === "unread"
        ? [
            Story.turnStarts(
              threadId,
              `[Inbox answer · Mix · v2 · ${third}]\nWhich intro?\nSecond`,
            ),
            Story.emit(Provider.turnCompleted(threadId)),
          ]
        : []),
      open(1, 3),
      Story.projection(threadId, (p) => {
        const revised = p.turnItems.find(
          (i) => i.type === "user_input_request" && i.requestId === third,
        );
        assert.ok(revised?.type === "user_input_request");
        assert.equal(revised.forkPriorQuestions?.[0]?.question, "Which version?");
        assert.equal(revised.questions[0]?.question, "Which intro?");
        assert.equal(
          revised.forkPriorQuestions?.[0]?.forkAuthor?.at,
          DateTime.formatIso(revised.startedAt!),
        );
        assert.equal(revised.questions[0]?.forkAuthor?.driver, p.providerThreads[0]?.driver);
        assert.isDefined(revised.questions[0]?.forkAuthor?.at);
        assert.lengthOf(
          p.messages.filter(
            (m) => m.text === `[Inbox answer · Mix · v2 · ${third}]\nWhich intro?\nSecond`,
          ),
          1,
        );
      }),
      ...(delivery === "active"
        ? [
            Story.when(verified),
            Story.projection(threadId, (p) => {
              const signIn = p.turnItems.find(
                (i) =>
                  i.type === "user_input_request" && i.requestId === forkInboxRequestId(askId, 3),
              );
              assert.ok(signIn?.type === "user_input_request");
              assert.equal(signIn.forkResolvedBy, "system");
            }),
            Story.projection(threadId, (p) =>
              assert.equal(
                p.messages.find((m) => m.id === `async-answer:${forkInboxRequestId(askId, 3)}`)
                  ?.createdBy,
                "system",
              ),
            ),
            Story.turnStarts(
              threadId,
              `[Verified sign-in · Sign in · v1 · ${forkInboxRequestId(askId, 3)}]\nConnect demo?\nSigned in to demo.`,
            ),
            Story.emit(Provider.turnCompleted(threadId)),
            Story.when(verified),
          ]
        : [
            Story.when(
              Thread.respond(threadId, forkInboxRequestId(askId, 3), { decision: "cancel" }),
            ),
          ]),
      open(1),
    );
  },
);

it.effect(
  "closes reported items on dispatch, rejects stale devices and ignores a late report",
  () => {
    const threadId = Thread.ref("bot-inbox");
    const taskReply = "upload: I cannot upload it. Can you check the file size?";
    const task = { kind: "do" as const, id: "upload", summary: "Upload artwork" };
    const proof = { kind: "do" as const, id: "proof", summary: "Review the printed proof" };
    const decide = {
      kind: "decide" as const,
      id: "mix",
      quiet: true as const,
      summary: "Pick the mix",
      due: "2038-01-01",
    };
    const bot: CommandBuilder = {
      _tag: "CommandBuilder",
      threadId,
      label: "bot",
      build: (ctx, tid) =>
        Effect.succeed({
          type: "thread.bot.set",
          commandId: ctx.nextCommandId("bot"),
          threadId: tid,
          botId: "artist",
        }),
    };
    const report = (summary = decide.summary, taskSummary = task.summary): CommandBuilder => ({
      _tag: "CommandBuilder",
      threadId,
      label: "report",
      build: (ctx, tid) =>
        Effect.succeed({
          type: "thread.bot.report",
          commandId: ctx.nextCommandId("report"),
          threadId: tid,
          asks: 1,
          owed: 2,
          due: false,
          status: "Preparing",
          items: [{ ...task, summary: taskSummary }, { ...decide, summary }, proof],
        }),
    });
    const reply = (stale = false, createdBy: "agent" | "user" = "user"): CommandBuilder => ({
      _tag: "CommandBuilder",
      threadId,
      label: "reply",
      build: (ctx, tid) =>
        Effect.succeed({
          type: "message.dispatch",
          commandId: ctx.nextCommandId("reply"),
          threadId: tid,
          messageId: ctx.nextMessageId("reply"),
          text: taskReply,
          attachments: [],
          dispatchMode: { type: "start_immediately" },
          createdBy,
          creationSource: "mobile",
          sender: { deviceType: "mobile", sameMachine: false },
          forkBotResolutions: [
            forkBotResolution(stale ? { ...task, summary: "Upload a track" } : task),
          ],
        }),
    });
    const until = "2037-12-30T00:00:00.000Z";
    const snooze: CommandBuilder = {
      _tag: "CommandBuilder",
      threadId,
      label: "later",
      build: (ctx, tid) =>
        Effect.succeed({
          type: "thread.bot.item.snooze",
          threadId: tid,
          commandId: ctx.nextCommandId("later"),
          itemId: decide.id,
          snoozedUntil: until,
        }),
    };
    const promote: CommandBuilder = {
      _tag: "CommandBuilder",
      threadId,
      label: "present",
      build: (ctx, tid) =>
        Effect.gen(function* () {
          const projection = yield* projectionOf(ctx.orchestrator, tid);
          return {
            type: "fork.inbox.record" as const,
            threadId: tid,
            commandId: ctx.nextCommandId("present"),
            session: projection.providerSessions[0]!.id,
            change: {
              type: "ask" as const,
              questions: [
                {
                  reportItemId: decide.id,
                  header: "Release",
                  question: "Which version?",
                  context: "One version is shorter.",
                  options: [],
                },
                { ...question, reportItemId: proof.id, question: proof.summary },
              ],
            },
          };
        }),
    };
    const pending = (ids: string[]) =>
      Story.projection(threadId, (p) =>
        assert.deepEqual(
          p.thread.botReport?.items?.map((i) => i.id),
          ids,
        ),
      );
    return story(
      Story.runningTurn(threadId, "Prepare a mix"),
      Story.emit(Provider.turnCompleted(threadId)),
      Story.when(bot),
      Story.when(report()),
      pending(["upload", "mix", "proof"]),
      Story.when(reply(false, "agent")),
      Story.rejected("OrchestratorDispatchError", /only a user reply/i),
      pending(["upload", "mix", "proof"]),
      Story.when(reply(true)),
      Story.rejected("OrchestratorDispatchError", /changed|closed/i),
      pending(["upload", "mix", "proof"]),
      Story.when(reply()),
      Story.turnStarts(
        threadId,
        `<user_device>The user sent this message from a device (mobile) on another machine (unknown host).</user_device>\n\n${taskReply}`,
      ),
      pending(["mix", "proof"]),
      Story.when(snooze),
      Story.when(promote),
      Story.rejected("OrchestratorDispatchError", /during \/here/),
      pending(["mix", "proof"]),
      Story.emit(Provider.turnCompleted(threadId)),
      Story.when(Thread.send(threadId, "/here", { createdBy: "agent", creationSource: "mcp" })),
      Story.turnStarts(threadId),
      Story.when(promote),
      Story.rejected("OrchestratorDispatchError", /routine bot decisions/),
      pending(["mix", "proof"]),
      Story.emit(Provider.turnCompleted(threadId)),
      Story.when(Thread.send(threadId, "/here")),
      Story.turnStarts(threadId),
      Story.when(promote),
      pending([]),
      Story.when(promote),
      Story.rejected("OrchestratorDispatchError", /open report item/i),
      Story.emit(Provider.turnCompleted(threadId)),
      Story.when(report()),
      pending([]),
      Story.when(report("Which mix should we release?", "Upload the final cover art")),
      pending([]),
      Story.projection(threadId, (p) => {
        const questions = p.turnItems.flatMap((i) =>
          i.type === "user_input_request" ? i.questions : [],
        );
        assert.lengthOf(questions, 2);
        const decision = questions.find((q) => q.forkReportItemId === decide.id);
        assert.equal(decision?.forkReportDue, decide.due);
        assert.equal(decision?.forkSnoozedUntil, until);
        assert.isTrue(questions.find((q) => q.forkReportItemId === proof.id)?.forkTask);
      }),
      Story.when(reply()),
      Story.rejected("OrchestratorDispatchError", /changed|closed/i),
      Story.projection(threadId, (p) =>
        assert.equal(p.messages.filter((m) => m.text === taskReply).length, 1),
      ),
    );
  },
);
