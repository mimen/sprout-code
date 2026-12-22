import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { describe, expect, it } from "vite-plus/test";

import {
  canSnoozeForkInboxEntry,
  type ForkInboxEntry,
  forkInboxLines,
  forkInboxSection,
  groupForkInbox,
  holdForkInboxLines,
  splitForkInbox,
} from "./forkInboxList.ts";

const at = (day: number, hour = 12, minute = 0) =>
  DateTime.toEpochMillis(
    DateTime.makeZonedUnsafe(
      { year: 2027, month: 1, day, hour, minute },
      { timeZone: DateTime.zoneMakeLocal(), adjustForTimeZone: true },
    ),
  );
const NOW = at(11);
const iso = (ms: number) => DateTime.formatIso(DateTime.makeUnsafe(ms));

const entry = (key: string, facts: Partial<ForkInboxEntry> = {}): ForkInboxEntry => ({
  environmentId: EnvironmentId.make("m5"),
  threadId: ThreadId.make(`bot-${facts.botId ?? key}`),
  botId: key,
  key,
  type: "question",
  title: key,
  category: "decision",
  createdAt: iso(at(1)),
  ...facts,
});
const keys = (entries: readonly ForkInboxEntry[]) => entries.map(({ key }) => key);
const draw = (entries: readonly ForkInboxEntry[], unfolded: ReadonlySet<string> = new Set()) =>
  forkInboxLines(groupForkInbox(splitForkInbox(entries, NOW).open, "priority", NOW), {
    nowMs: NOW,
    unfolded,
    fold: true,
  });
const read = (lines: ReturnType<typeof draw>) =>
  lines.map((line) =>
    line.type === "entry"
      ? line.entry.key
      : line.type === "group"
        ? `# ${line.key} ${line.count}`
        : `+${line.count}`,
  );

describe("the Inbox list", () => {
  it("puts a date first, then someone waiting, then the oldest, in every section", () => {
    const entries = [
      entry("young"),
      entry("old", { createdAt: iso(at(1) - 1) }),
      entry("waits", { waiting: { who: "Chris" }, createdAt: iso(at(10)) }),
      entry("far", { due: "2027-02-01" }),
      entry("last-of-week", { due: "2027-01-18" }),
      entry("after-week", { due: "2027-01-19" }),
      entry("waits-today", { waiting: { who: "Mimi", by: "2027-01-11" } }),
      entry("today", { due: "2027-01-11" }),
      entry("at-four", { due: iso(at(11, 16, 23)) }),
      entry("passed", { due: "2027-01-08" }),
    ];
    expect(read(draw(entries))).toEqual([
      "# today 4",
      "passed",
      "at-four",
      "today",
      "waits-today",
      "# week 1",
      "last-of-week",
      "# whenever 5",
      "after-week",
      "far",
      "waits",
      "old",
      "young",
    ]);
  });

  it("moves an item into Today at local midnight, and a snoozed one back when it wakes", () => {
    const due = entry("due", { due: "2027-01-12" });
    expect(forkInboxSection(due, at(11, 23, 59))).toBe("week");
    expect(forkInboxSection(due, at(12, 0, 0))).toBe("today");
    const snoozed = entry("later", { snoozedUntil: iso(at(12)) });
    expect(splitForkInbox([snoozed], at(12) - 1).snoozed).toHaveLength(1);
    expect(keys(splitForkInbox([snoozed], at(12)).open)).toEqual(["later"]);
  });

  it("folds one bot's run after two, but never what is due today", () => {
    const loud = (key: string, facts?: Partial<ForkInboxEntry>) =>
      entry(key, { botId: "loud", ...facts });
    const entries = [
      ...["a", "b", "c"].map((key) => loud(key, { due: "2027-01-11" })),
      ...["w1", "w2", "w3"].map((key) => loud(key, { waiting: { who: "Mimi", by: "2027-01-11" } })),
      ...["d", "e", "f", "g"].map((key) => loud(key)),
      entry("other", { createdAt: iso(at(5)) }),
    ];
    const lines = draw(entries);
    expect(read(lines)).toEqual([
      "# today 6",
      "a",
      "b",
      "c",
      "w1",
      "w2",
      "+1",
      "# whenever 5",
      "d",
      "e",
      "+2",
      "other",
    ]);
    const fold = lines.findLast((line) => line.type === "fold")!;
    expect(read(draw(entries, new Set([fold.id]))).slice(-6)).toEqual([
      "d",
      "e",
      "f",
      "g",
      "+2",
      "other",
    ]);
  });

  it("keeps every line in place under the pointer", () => {
    const before = draw([entry("a"), entry("b"), entry("c")]);
    const held = holdForkInboxLines(before, [
      entry("urgent", { due: "2027-01-11" }),
      entry("a", { title: "Renamed" }),
      entry("c"),
    ]);
    expect(read(held)).toEqual(read(before));
    expect(held.map((line) => line.type === "entry" && line.closed === true)).toEqual([
      false,
      false,
      true,
      false,
    ]);
    expect(held[1]).toMatchObject({ entry: { title: "Renamed" } });
  });

  it("marks reported items, drafts, and async questions snoozable, but not secrets or live pickers", () => {
    expect(canSnoozeForkInboxEntry(entry("q", { type: "question", version: "1" }))).toBe(true);
    expect(canSnoozeForkInboxEntry(entry("live", { type: "question", version: "" }))).toBe(false);
    expect(
      canSnoozeForkInboxEntry(entry("rep", { type: "question", reported: true, itemId: "ARC-1" })),
    ).toBe(true);
    expect(canSnoozeForkInboxEntry(entry("d", { type: "draft" }))).toBe(true);
    expect(canSnoozeForkInboxEntry(entry("s", { type: "secret" }))).toBe(false);
  });
});
