import {
  type ForkBriefingInput,
  type ForkBriefingIssue,
  OrchestratorMcpFailure,
  type ThreadId,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";

import * as ForkBots from "../../../orchestration-v2/ForkBots.ts";

const seriesKey = (name: string) => name.replace(/\s+/g, " ").trim().toLowerCase();
const refuse = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

/** A bot sends only reports the user signed up for, each with a page it rendered in its thread. */
export const checkedForkBriefings = Effect.fn("ForkBriefings.checked")(function* (
  thread: { readonly id: ThreadId; readonly botId: string },
  reports: readonly ForkBriefingInput[],
) {
  if (!reports.length) return [];
  const bots = yield* ForkBots.ForkBots;
  const signedUp = new Map(
    (yield* bots.readReports(thread.botId)).map((name) => [seriesKey(name), name]),
  );
  return yield* Effect.forEach(reports, ({ report: name, takeaway, attachmentId }) =>
    Effect.gen(function* () {
      const report = signedUp.get(seriesKey(name));
      if (!report)
        return yield* refuse(
          `The user has not signed up for a report named "${name}". Signed up: ${[...signedUp.values()].join(", ") || "none"}. A new report needs the user's yes and its name under \`reports\` in your brief.`,
        );
      const render = yield* bots.findRender(thread.id, attachmentId);
      if (!render)
        return yield* refuse(
          `${attachmentId} is not a page html_render returned in this thread. Publish the report with html_render here and pass its attachmentId.`,
        );
      return {
        report,
        takeaway: takeaway.replace(/\s+/g, " "),
        attachmentId,
        height: render.height,
        ...(render.heights ? { heights: render.heights } : {}),
      } satisfies ForkBriefingIssue;
    }),
  );
});
