import { canonicalJsonDigest } from "./canonicalDigest.ts";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";

import { IsoDateTime, TrimmedNonEmptyString } from "./baseSchemas.ts";

/**
 * Fork: a briefing is one issue of a recurring page a bot writes for the user to read. The app calls
 * it a Report; `ForkBotReport` is a bot's end-of-run status and something else.
 */

/** Issues kept of each series: seven months of one sent twice a week. */
export const FORK_BRIEFINGS_KEPT = 60;

const text = (max: number) => TrimmedNonEmptyString.check(Schema.isMaxLength(max));

/** What a bot passes. Everything else about the page comes from the render itself. */
export const ForkBriefingInputs = Schema.Array(
  Schema.Struct({
    report: text(80).annotate({ description: "A name from your brief's `reports`" }),
    takeaway: text(200).annotate({ description: "What it says, in one sentence" }),
    attachmentId: text(256).annotate({ description: "From html_render in this thread" }),
  }),
).check(Schema.isMaxLength(3));
export type ForkBriefingInput = (typeof ForkBriefingInputs.Type)[number];

/** A render's height, as `html_render` measured it. */
const HeightFields = {
  height: Schema.Number,
  heights: Schema.optional(Schema.Array(Schema.Tuple([Schema.Int, Schema.Number]))),
};

/** One issue whose name and page the server has checked. */
export const ForkBriefingIssue = Schema.Struct({
  /** Its title, and the key of its series. */
  report: TrimmedNonEmptyString,
  takeaway: Schema.String,
  attachmentId: TrimmedNonEmptyString,
  ...HeightFields,
});
export type ForkBriefingIssue = typeof ForkBriefingIssue.Type;

export const ForkBriefing = Schema.Struct({
  id: TrimmedNonEmptyString,
  ...ForkBriefingIssue.fields,
  at: IsoDateTime,
  /** When the user was done with it. */
  doneAt: Schema.optional(IsoDateTime),
});
export type ForkBriefing = typeof ForkBriefing.Type;

type Briefings = readonly ForkBriefing[];

/** Adds what is new, oldest first. The page names the issue, so sending it again changes nothing. */
export function addForkBriefings(
  kept: Briefings,
  sent: readonly ForkBriefingIssue[],
  now: DateTime.Utc,
): Briefings {
  const briefings = [...kept];
  for (const issue of sent) {
    const id = canonicalJsonDigest([issue.report, issue.attachmentId]);
    if (briefings.some((briefing) => briefing.id === id)) continue;
    const series = briefings.filter(({ report }) => report === issue.report);
    if (series.length >= FORK_BRIEFINGS_KEPT) briefings.splice(briefings.indexOf(series[0]!), 1);
    briefings.push({ id, ...issue, at: DateTime.formatIso(now) });
  }
  return briefings;
}

/** The newest issue of each series, newest first. */
export const latestForkBriefings = (briefings: Briefings | undefined): Briefings =>
  [...new Map((briefings ?? []).map((briefing) => [briefing.report, briefing])).values()].sort(
    (left, right) => right.at.localeCompare(left.at),
  );

/** Only the newest issue of a series is ever unread. */
export const unreadForkBriefings = (briefings: Briefings | undefined): Briefings =>
  latestForkBriefings(briefings).filter(({ doneAt }) => doneAt === undefined);

/** Every issue but the unread ones, newest first. */
export function pastForkBriefings(briefings: Briefings | undefined): Briefings {
  const unread = new Set(unreadForkBriefings(briefings));
  return (briefings ?? []).filter((briefing) => !unread.has(briefing)).toReversed();
}

/** Marks the unread ones among `ids`, or returns the same list when there are none. */
export function finishForkBriefings(
  briefings: Briefings | undefined,
  ids: ReadonlySet<string>,
  now: DateTime.Utc,
): Briefings | undefined {
  const finished = new Set(unreadForkBriefings(briefings).filter(({ id }) => ids.has(id)));
  return finished.size
    ? briefings!.map((briefing) =>
        finished.has(briefing) ? { ...briefing, doneAt: DateTime.formatIso(now) } : briefing,
      )
    : briefings;
}
