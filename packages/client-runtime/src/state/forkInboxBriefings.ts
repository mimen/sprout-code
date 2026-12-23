import type { EnvironmentId, ForkInboxBriefingRow } from "@t3tools/contracts";
import { forkInboxReply } from "@t3tools/contracts";
import type { HtmlRenderReference } from "@t3tools/shared/htmlRender";

import type { ForkInboxSubject } from "./forkInboxActions.ts";
import { type ForkInboxHistoryEntry, forkInboxVersionId } from "./forkInboxList.ts";

/** Fork: the pages bots write for the user, which the app calls Reports, the same on every client. */

export type ForkInboxBriefingEntry = ForkInboxBriefingRow & {
  readonly environmentId: EnvironmentId;
};

export const forkInboxBriefingId = (briefing: ForkInboxBriefingEntry) =>
  forkInboxVersionId({ ...briefing, key: briefing.id });

const SHOWN = 2;

export type ForkInboxBriefingLine =
  | { readonly type: "briefing"; readonly id: string; readonly briefing: ForkInboxBriefingEntry }
  /** What the section folds away, or folds back once open. */
  | {
      readonly type: "briefings";
      readonly id: "briefings";
      readonly count: number;
      readonly open: boolean;
    };

/** The Reports section: two, and the rest behind a row. */
export function forkInboxBriefingLines(
  briefings: readonly ForkInboxBriefingEntry[],
  open: boolean,
): ForkInboxBriefingLine[] {
  const count = Math.max(0, briefings.length - SHOWN);
  return [
    ...(open ? briefings : briefings.slice(0, SHOWN)).map((briefing) => ({
      type: "briefing" as const,
      id: forkInboxBriefingId(briefing),
      briefing,
    })),
    ...(count ? [{ type: "briefings" as const, id: "briefings" as const, count, open }] : []),
  ];
}

export function matchesForkInboxBriefing(
  briefing: ForkInboxBriefingEntry,
  botName: string,
  search: string,
) {
  const text = `${briefing.report}\n${briefing.takeaway}\n${botName}`.toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** The unread one to open once `done` is, or none. */
export const nextForkInboxBriefing = (
  unread: readonly ForkInboxBriefingEntry[],
  done: ForkInboxBriefingEntry,
) => unread.find((briefing) => forkInboxBriefingId(briefing) !== forkInboxBriefingId(done));

/** The page, for the frame each client renders `html_render` pages in. */
export const forkInboxBriefingPage = (briefing: ForkInboxBriefingEntry): HtmlRenderReference => ({
  attachmentId: briefing.attachmentId,
  title: briefing.report,
  height: briefing.height,
  ...(briefing.heights ? { heights: briefing.heights } : {}),
});

/** "Dec 23", or "Wed, Dec 23" among other issues. Another year is named. */
export function forkInboxBriefingDate(
  at: string,
  options: {
    readonly nowMs: number;
    readonly locale: string | undefined;
    readonly weekday?: boolean;
  },
) {
  // oxlint-disable-next-line effecttsgo/global-date -- labels follow the device's own calendar
  const [date, now] = [new Date(at), new Date(options.nowMs)];
  return date.toLocaleDateString(options.locale, {
    month: "short",
    day: "numeric",
    ...(options.weekday ? { weekday: "short" } : {}),
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** What a reply is about. Its own key, because a reply leaves the report unread. */
export const forkInboxBriefingSubject = (briefing: ForkInboxBriefingEntry): ForkInboxSubject => ({
  environmentId: briefing.environmentId,
  threadId: briefing.threadId,
  key: `reply:${briefing.id}`,
  title: briefing.report,
});

/** Quotes the report to its bot, in English like all else it reads. */
export function forkInboxBriefingReply(briefing: ForkInboxBriefingEntry, reply: string) {
  // oxlint-disable-next-line effecttsgo/global-date -- the date the user saw it under
  const date = new Date(briefing.at).toLocaleDateString("en-US", { dateStyle: "medium" });
  return forkInboxReply(`${briefing.report}, ${date}`, reply);
}

/** One bot's past issues under the name of their series, in the order they come: newest first. */
export function groupForkInboxBriefings(briefings: readonly ForkInboxBriefingEntry[]) {
  const series = new Map<string, ForkInboxBriefingEntry[]>();
  for (const briefing of briefings) {
    const issues = series.get(briefing.report);
    if (issues) issues.push(briefing);
    else series.set(briefing.report, [briefing]);
  }
  return Array.from(series, ([report, issues]) => ({ report, issues }));
}

/** A finished report as a line of the history, which leads to its past issues. */
export const forkInboxBriefingHistory = (
  briefing: ForkInboxBriefingEntry,
): ForkInboxHistoryEntry => ({
  environmentId: briefing.environmentId,
  threadId: briefing.threadId,
  botId: briefing.botId,
  key: briefing.id,
  type: "report",
  title: briefing.report,
  category: "report",
  outcome: "done",
  closedAt: briefing.doneAt ?? briefing.at,
});
