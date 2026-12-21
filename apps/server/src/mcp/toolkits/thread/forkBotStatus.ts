import {
  ForkBotReportedItems,
  OrchestrationV2DispatchCommandResult,
  OrchestratorMcpFailure,
} from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { McpSchema, Tool } from "effect/ai";

import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { dispatchFailure, newCommandId, readThread } from "../../threadAccess.ts";

export const ForkBotStatusTool = Tool.make("t3_bot_status", {
  description: [
    "End every bot run with this, on your own bot thread.",
    "`items`: your whole queue for the user, `[]` when nothing is open. Each entry has your `id` for it, a `summary` of at most 120 characters for the queue's one-line row, and an ISO `due` date when there is one.",
    "A `decide` is a quiet backlog item for the next /here review. Include question, Markdown context (up to 2000 characters) and 2 to 4 options with label and description. At check-in, refresh the facts, drop stale items and use t3_ask_user with reportItemId to present remaining decisions. Omit promoted items from the report.",
    "Use `do` only for personal commitments. For new tasks pass commitment {itemId,quote} from t3_list_requests and copy its title as summary (first 120 characters). Keep id and summary for updates. If access blocks your work, ask only for the minimum unlock. Use t3_ask_user with signInInstanceId for provider sign-in or request_secret for credentials. For sign-in outside T3 mark the do item manualAuth:true. Resume the work yourself after access is restored.",
    "Keep a task's id until answered. Any task reply closes that item and hands work back to you. Check what the user actually did or authorized and handle the rest within your permissions. Offer a decision for further steps. Give each task current Markdown context (up to 2000 characters), steps and what counts as done. Omit credentials, codes and private sign-in links.",
    "The counts and whether something is due are derived from `items`. `status`: one line, under 80 characters, on where your area stands. The sidebar shows it on your row.",
  ].join(" "),
  parameters: Schema.Struct({
    items: ForkBotReportedItems.annotate({
      description:
        "Required. One entry per open ask (`decide`, with question, context and options) or commitment (`do`), or `[]` if none.",
    }).annotateKey({
      messageMissingKey:
        "Send `items`: one entry per open ask (`decide`, with question, context and options) or commitment (`do`), or `[]` if none.",
    }),
    status: Schema.String.check(Schema.isMaxLength(2000)),
  }),
  success: OrchestrationV2DispatchCommandResult,
  failure: OrchestratorMcpFailure,
  failureMode: "return" as const,
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    SecureRandom.SecureRandom,
  ],
})
  // It writes only the caller's own thread, so a read-only or plan-mode bot can still report.
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(McpSchema.EnabledWhen, McpInvocationContext.hiddenFromOutsideClients);

export const forkBotStatusHandler = McpToolAccess.actsAsCaller(
  (input: { readonly items: typeof ForkBotReportedItems.Type; readonly status: string }) =>
    Effect.gen(function* () {
      const { threads, scope, projection } = yield* readThread();
      if (!scope.thread || scope.thread.threadId !== projection.thread.id) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "A calling thread is required.",
        });
      }
      if (!projection.thread.botId) {
        return yield* new OrchestratorMcpFailure({
          code: "invalid_request",
          message: "This thread has no bot. Only a bot thread reports its status.",
        });
      }
      const result = yield* threads
        .dispatch({
          type: "thread.bot.report",
          commandId: yield* newCommandId(),
          threadId: projection.thread.id,
          session: scope.thread.providerSessionId,
          // The report reads asks, owed and due from the items.
          asks: 0,
          status: input.status,
          due: false,
          items: input.items.map((item) =>
            item.kind === "decide" ? { ...item, quiet: true as const } : item,
          ),
        })
        .pipe(Effect.mapError(dispatchFailure));
      return { sequence: result.sequence };
    }),
);
