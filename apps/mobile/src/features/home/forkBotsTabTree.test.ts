import { describe, expect, it } from "vite-plus/test";

import { FORK_BOTS_TAB_TOP_QUIET, resolveForkBotsTab } from "./forkBotsTabTree";

const ran = {
  status: "completed",
  completedAt: "2026-12-01T10:00:00.000Z",
} as const;

function thread(title: string, extra: Record<string, unknown> = {}) {
  return {
    environmentId: "env",
    id: title,
    title,
    botId: null,
    settledOverride: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    interactionMode: "default",
    runtime: null,
    lastVisitedAt: "2026-12-01T11:00:00.000Z",
    latestRun: ran,
    ...extra,
  } as never as Parameters<typeof resolveForkBotsTab>[0][number] & { readonly waits?: boolean };
}

const bot = (title: string, extra: Record<string, unknown> = {}) =>
  thread(title, { botId: title.toLowerCase(), ...extra });
const owned = (title: string, owner: string, waits = false) =>
  thread(title, { ownerBotThreadId: owner, waits });

const groups: Record<string, { group?: string; lead?: boolean; parent?: string }> = {
  Chief: { group: "cos", lead: true },
  Email: { group: "cos" },
  Notes: { group: "cos" },
  Finance: {},
  Music: {},
};
const asking = { hasPendingUserInput: true };
const threads = [
  bot("Chief", { botReport: { asks: 2, status: "Brief sent", reportedAt: ran.completedAt } }),
  bot("Email"),
  bot("Notes"),
  bot("Finance", asking),
  bot("Music"),
  owned("Reply to Shotgun", "Email", true),
  owned("Draft newsletter", "Email"),
  owned("Approve payment", "Finance", true),
  owned("Reconcile", "Finance"),
];

const resolve = (open: string[] = [], revealed: string[] = [], showAll = false) =>
  resolveForkBotsTab(threads, {
    inboxCount: (each) => (each.title === "Chief" ? 2 : 0),
    grouping: (each) => groups[each.title] ?? null,
    open: new Set(open.map((title) => `env:${title}`)),
    revealed: new Set(
      revealed.map((key) => (key === FORK_BOTS_TAB_TOP_QUIET ? key : `env:${key}`)),
    ),
    showAll,
    nowMs: Date.parse("2026-12-01T12:00:00.000Z"),
    waiting: (each) => (each as { waits?: boolean }).waits === true,
  });

const outline = (result: ReturnType<typeof resolve>) =>
  result.entries.map((entry) =>
    entry.kind === "quiet"
      ? `${"  ".repeat(entry.depth)}[${entry.bots.map((each) => each.title).join(",")}${entry.revealed ? " shown" : ""}]`
      : `${"  ".repeat(entry.depth)}${entry.thread.title}`,
  );

describe("resolveForkBotsTab", () => {
  it("keeps waiting owned threads under collapsed bots and folds quiet bots", () => {
    expect(outline(resolve())).toEqual([
      "Finance",
      "  Approve payment",
      "Chief",
      "  Reply to Shotgun",
      "[Music]",
    ]);
  });

  it("opens a department to its hot members, their waiting threads, and a quiet row", () => {
    expect(outline(resolve(["Chief"]))).toEqual([
      "Finance",
      "  Approve payment",
      "Chief",
      "  Email",
      "    Reply to Shotgun",
      "  [Notes]",
      "[Music]",
    ]);
    expect(outline(resolve(["Chief", "Email", "Finance"], ["Chief"]))).toContain(
      "    Draft newsletter",
    );
    expect(outline(resolve(["Chief"], ["Chief"]))).toContain("  Notes");
  });

  it("shows every bot under Show all or once the bottom row is revealed", () => {
    expect(outline(resolve([], [], true))).toEqual([
      "Finance",
      "  Approve payment",
      "Chief",
      "  Reply to Shotgun",
      "Music",
    ]);
    expect(outline(resolve([], [FORK_BOTS_TAB_TOP_QUIET])).slice(-2)).toEqual([
      "[Music shown]",
      "Music",
    ]);
  });

  it("nests a bot under its parent bot, folding and opening each level on its own", () => {
    const files: typeof groups = {
      Events: { group: "auf", lead: true },
      Weekend: { group: "auf", parent: "events" },
      Budget: { group: "auf", parent: "weekend" },
      Graphics: { group: "auf", parent: "weekend" },
    };
    const team = [
      ...["Events", "Weekend", "Budget", "Graphics"].map((title) => bot(title)),
      owned("Approve quote", "Budget", true),
    ];
    const opened = (...open: string[]) =>
      outline(
        resolveForkBotsTab(team, {
          inboxCount: () => 0,
          grouping: (each) => files[each.title] ?? null,
          open: new Set(open.map((title) => `env:${title}`)),
          revealed: new Set(),
          showAll: false,
          nowMs: Date.parse("2026-12-01T12:00:00.000Z"),
          waiting: (each) => (each as { waits?: boolean }).waits === true,
        }),
      );
    expect(opened()).toEqual(["Events", "  Approve quote"]);
    expect(opened("Events")).toEqual(["Events", "  Weekend", "    Approve quote"]);
    expect(opened("Events", "Weekend")).toEqual([
      "Events",
      "  Weekend",
      "    Budget",
      "      Approve quote",
      "    [Graphics]",
    ]);
  });

  it("counts bots that want the user or own a waiting thread", () => {
    const result = resolve();
    expect(result.needsYou.map((each) => each.title).sort()).toEqual(["Chief", "Email", "Finance"]);
    const chief = result.entries[2];
    expect(chief?.kind === "bot" && [chief.inboxCount, chief.divider]).toEqual([2, true]);
  });

  it("counts a replied bot only for its asks, and its row keeps them", () => {
    const reply = { botReply: { completedAt: "2026-12-01T11:30:00.000Z" } };
    const report = { asks: 1, status: "Two drafts", reportedAt: ran.completedAt };
    const result = resolveForkBotsTab(
      [bot("Replied", reply), bot("Asker", { ...reply, botReport: report })],
      {
        grouping: () => null,
        inboxCount: (each) => (each.title === "Asker" ? 1 : 0),
        open: new Set(),
        revealed: new Set(),
        showAll: false,
        nowMs: Date.parse("2026-12-01T12:00:00.000Z"),
        waiting: () => false,
      },
    );
    expect(result.needsYou.map((each) => each.title)).toEqual(["Asker"]);
    const asker = result.entries.find(
      (entry) => entry.kind === "bot" && entry.thread.title === "Asker",
    );
    expect(asker?.kind === "bot" && [asker.state, asker.inboxCount]).toEqual(["replied", 1]);
  });

  it("keeps the place of a bot the user is chatting with, and says nothing there", () => {
    const chatting = { ...asking, botChatAt: ran.completedAt };
    const result = resolveForkBotsTab([bot("Finance", chatting), bot("Music")], {
      grouping: () => null,
      inboxCount: () => 3,
      open: new Set(),
      revealed: new Set(),
      showAll: false,
      nowMs: Date.parse("2026-12-01T12:00:00.000Z"),
      waiting: () => false,
    });
    const place = result.entries[0];
    expect(place?.kind === "bot" && [place.away, place.inboxCount, place.state]).toEqual([
      true,
      0,
      "quiet",
    ]);
    expect(result.needsYou.map((each) => each.title)).toEqual(["Music"]);
  });
});
