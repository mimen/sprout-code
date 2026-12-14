import {
  type BotGrouping,
  type BotRowState,
  type BotThread,
  botAsks,
  botAsksDue,
  botOwed,
  botRowAsks,
  botRowOwed,
  botRowState,
} from "@t3tools/client-runtime/state/fork-bots-section";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";

/**
 * fork: bots-tab. The Bots tab as a tree: each department's head bot, its members under it, and
 * the threads each bot owns under that bot. Quiet bots fold into one row per department and one
 * at the bottom.
 */
export type ForkBotsTabEntry<T> =
  | {
      readonly kind: "bot";
      readonly key: string;
      readonly thread: T;
      readonly state: BotRowState;
      readonly depth: 0 | 1;
      readonly expanded: boolean;
      /** It has owned threads or members to open. */
      readonly expandable: boolean;
      /** Every open thread it owns, which its menu snoozes or settles. */
      readonly owned: readonly T[];
      /** Owned threads the collapsed row hides. */
      readonly hiddenOwned: number;
      readonly asks: number;
      readonly owed: number;
      readonly due: boolean;
      /** A hairline above it: it starts a department after another. */
      readonly divider: boolean;
    }
  | { readonly kind: "owned"; readonly key: string; readonly thread: T; readonly depth: 1 | 2 }
  | {
      readonly kind: "quiet";
      readonly key: string;
      readonly bots: readonly T[];
      readonly depth: 0 | 1;
      readonly revealed: boolean;
      readonly divider: boolean;
    };

export type ForkBotsTabThread = BotThread & {
  readonly ownerBotThreadId?: string | null | undefined;
  readonly pinnedAt?: string | null | undefined;
};

const WAITING_STATUSES = new Set(["input", "approval", "request", "failed", "limited"]);

/** An owned thread the user must act on: a question, an approval, or a failure. */
export const forkBotsTabWaiting = (thread: EnvironmentThreadShell) =>
  WAITING_STATUSES.has(resolveThreadListRowStatus(thread));

/** The tree's threads: live bots, and the open threads they own that are not snoozed. */
export function forkBotsTabTreeThreads(
  threads: readonly EnvironmentThreadShell[],
  now: string,
  environmentId: string | null,
) {
  return threads.filter(
    (thread) =>
      thread.archivedAt === null &&
      (environmentId === null || thread.environmentId === environmentId) &&
      (thread.botId != null ||
        (thread.ownerBotThreadId != null &&
          thread.settledOverride !== "settled" &&
          !effectiveSnoozed(thread, { now }))),
  );
}

/** The bottom row's reveal key; a department's is its head's key. */
export const FORK_BOTS_TAB_TOP_QUIET = "top";

const keyOf = (thread: { readonly environmentId: string; readonly id: string }) =>
  `${thread.environmentId}:${thread.id}`;

/** Wants the user: asking, replied, failed, or holding asks. */
const wantsYou = (state: BotRowState) => state !== "working" && state !== "quiet";

export function resolveForkBotsTab<T extends ForkBotsTabThread>(
  threads: readonly T[],
  input: {
    readonly grouping: (thread: T) => BotGrouping | null;
    readonly open: ReadonlySet<string>;
    readonly revealed: ReadonlySet<string>;
    readonly showAll: boolean;
    readonly nowMs: number;
    /** An owned thread waiting on the user, which stays listed under a collapsed bot. */
    readonly waiting: (thread: T) => boolean;
  },
) {
  const bots: T[] = [];
  const ownedBy = new Map<string, T[]>();
  for (const thread of threads) {
    if (thread.botId) bots.push(thread);
    else if (thread.ownerBotThreadId) {
      const owner = `${thread.environmentId}:${thread.ownerBotThreadId}`;
      ownedBy.set(owner, [...(ownedBy.get(owner) ?? []), thread]);
    }
  }
  const byTitle = (left: T, right: T) => left.title.localeCompare(right.title);
  const stateOf = new Map(bots.map((thread) => [thread, botRowState(thread, input.nowMs)]));
  const owned = (bot: T) => ownedBy.get(keyOf(bot)) ?? [];
  const waitingOwned = (bot: T) => owned(bot).filter(input.waiting);
  const hot = (bot: T) => stateOf.get(bot) !== "quiet" || waitingOwned(bot).length > 0;

  const departments = new Map<string, T[]>();
  for (const bot of [...bots].sort(byTitle)) {
    const name = input.grouping(bot)?.group;
    const key = name === undefined ? `bot:${keyOf(bot)}` : `group:${name}`;
    departments.set(key, [...(departments.get(key) ?? []), bot]);
  }
  const units = [...departments.values()].map((members) => {
    const leads = members.filter((bot) => input.grouping(bot)?.lead === true);
    const head = leads.find((bot) => bot.settledOverride !== "settled") ?? leads[0] ?? members[0]!;
    const rest = members
      .filter((bot) => bot !== head)
      .sort(
        (left, right) =>
          Number(stateOf.get(right) === "asking") - Number(stateOf.get(left) === "asking") ||
          byTitle(left, right),
      );
    return { head, rest, members, hot: members.some(hot) };
  });
  units.sort(
    (left, right) =>
      Number(right.head.pinnedAt != null) - Number(left.head.pinnedAt != null) ||
      Number(right.members.some((bot) => stateOf.get(bot) === "asking")) -
        Number(left.members.some((bot) => stateOf.get(bot) === "asking")) ||
      byTitle(left.head, right.head),
  );

  const entries: ForkBotsTabEntry<T>[] = [];
  const botEntry = (bot: T, depth: 0 | 1, members: readonly T[]) => {
    const state = stateOf.get(bot)!;
    const expanded = input.open.has(keyOf(bot));
    const folded = !expanded && members.length > 0;
    const all = [bot, ...members];
    const shownOwned = expanded ? owned(bot) : waitingOwned(bot);
    entries.push({
      kind: "bot",
      key: keyOf(bot),
      thread: bot,
      state,
      depth,
      expanded,
      expandable: owned(bot).length > 0 || members.length > 0,
      owned: owned(bot),
      hiddenOwned: owned(bot).length - shownOwned.length,
      // A folded department counts its members' asks, like the web's group row.
      asks: folded
        ? all.reduce((sum, each) => sum + botAsks(each, input.nowMs), 0)
        : botRowAsks(state, bot, input.nowMs),
      owed: folded ? all.reduce((sum, each) => sum + botOwed(each), 0) : botRowOwed(state, bot),
      due: (folded ? all : [bot]).some((each) => botAsksDue(each, input.nowMs)),
      divider: depth === 0 && entries.length > 0,
    });
    for (const thread of shownOwned)
      entries.push({ kind: "owned", key: keyOf(thread), thread, depth: depth === 0 ? 1 : 2 });
    return expanded;
  };
  const quiet = (key: string, folded: readonly T[], depth: 0 | 1) => {
    if (folded.length === 0) return;
    entries.push({
      kind: "quiet",
      key,
      bots: folded,
      depth,
      revealed: input.revealed.has(key),
      divider: depth === 0 && entries.length > 0,
    });
  };

  const unitEntries = (unit: (typeof units)[number]) => {
    const expanded = botEntry(unit.head, 0, unit.rest);
    if (!expanded) {
      // A collapsed department still lists what its members wait on the user for.
      for (const member of unit.rest)
        for (const thread of waitingOwned(member))
          entries.push({ kind: "owned", key: keyOf(thread), thread, depth: 1 });
      return;
    }
    const headKey = keyOf(unit.head);
    const revealed = input.showAll || input.revealed.has(headKey);
    const hidden = unit.rest.filter((member) => !input.showAll && !hot(member));
    for (const member of unit.rest)
      if (revealed || !hidden.includes(member)) botEntry(member, 1, []);
    quiet(headKey, hidden, 1);
  };

  const topRevealed = input.revealed.has(FORK_BOTS_TAB_TOP_QUIET);
  const quietUnits = units.filter((unit) => !input.showAll && !unit.hot);
  for (const unit of units) if (!quietUnits.includes(unit)) unitEntries(unit);
  quiet(
    FORK_BOTS_TAB_TOP_QUIET,
    quietUnits.flatMap((unit) => unit.members),
    0,
  );
  if (topRevealed) for (const unit of quietUnits) unitEntries(unit);

  const needsYou = bots.filter(
    (bot) => wantsYou(stateOf.get(bot)!) || waitingOwned(bot).length > 0,
  );
  return { entries, needsYou, waitingOwned };
}

/** Where a bot sits: its department head, or itself. Expanding both shows its row. */
export function forkBotsTabPathTo<T extends ForkBotsTabThread>(
  bots: readonly T[],
  target: T,
  grouping: (thread: T) => BotGrouping | null,
): string[] {
  const name = grouping(target)?.group;
  if (name === undefined) return [];
  const members = bots.filter((bot) => bot.botId && grouping(bot)?.group === name);
  const leads = members.filter((bot) => grouping(bot)?.lead === true);
  const head =
    leads.find((bot) => bot.settledOverride !== "settled") ??
    leads[0] ??
    [...members].sort((left, right) => left.title.localeCompare(right.title))[0];
  return head === undefined || head === target ? [] : [keyOf(head)];
}
