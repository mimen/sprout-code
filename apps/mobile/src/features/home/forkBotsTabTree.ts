import {
  type BotGrouping,
  type BotRowState,
  type BotThread,
  type BotTreeNode,
  botAsksDue,
  botRowState,
  buildBotTree,
} from "@t3tools/client-runtime/state/fork-bots-section";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { isForkBotChatting } from "@t3tools/contracts";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadListRowStatus } from "@t3tools/client-runtime/state/thread-status";

/**
 * fork: bots-tab. The Bots tab as a tree: each department's head bot, its members under it, bots
 * under their parent bot to any depth, and the threads each bot owns under that bot. Quiet bots
 * fold into one row per parent and one at the bottom.
 */
export type ForkBotsTabEntry<T> =
  | {
      readonly kind: "bot";
      readonly key: string;
      readonly thread: T;
      readonly state: BotRowState;
      readonly depth: number;
      readonly expanded: boolean;
      /** It has owned threads or members to open. */
      readonly expandable: boolean;
      /** Every open thread it owns, which its menu snoozes or settles. */
      readonly owned: readonly T[];
      /** Owned threads the collapsed row hides. */
      readonly hiddenOwned: number;
      readonly inboxCount: number;
      readonly due: boolean;
      /** The bot sits in Chats while the user chats with it; this row only holds its place. */
      readonly away: boolean;
      /** A hairline above it: it starts a department after another. */
      readonly divider: boolean;
    }
  | { readonly kind: "owned"; readonly key: string; readonly thread: T; readonly depth: number }
  | {
      readonly kind: "quiet";
      readonly key: string;
      readonly bots: readonly T[];
      readonly depth: number;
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

/** The bottom row's reveal key; any other is the key of the bot above it. */
export const FORK_BOTS_TAB_TOP_QUIET = "top";

const keyOf = (thread: { readonly environmentId: string; readonly id: string }) =>
  `${thread.environmentId}:${thread.id}`;

export function resolveForkBotsTab<T extends ForkBotsTabThread>(
  threads: readonly T[],
  input: {
    readonly grouping: (thread: T) => BotGrouping | null;
    readonly inboxCount: (thread: T) => number;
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
  // What a bot in Chats wants shows there, so its place here says nothing.
  const away = isForkBotChatting;
  const stateOf = new Map(
    bots.map((thread) => [thread, away(thread) ? "quiet" : botRowState(thread, input.nowMs)]),
  );
  const inboxCount = (thread: T) => (away(thread) ? 0 : input.inboxCount(thread));
  const owned = (bot: T) => ownedBy.get(keyOf(bot)) ?? [];
  const waitingOwned = (bot: T) =>
    owned(bot).filter((thread) => input.waiting(thread) || input.inboxCount(thread) > 0);
  const hot = (bot: T) =>
    away(bot) ||
    stateOf.get(bot) !== "quiet" ||
    inboxCount(bot) > 0 ||
    waitingOwned(bot).length > 0;

  type Node = { readonly bot: T; readonly children: readonly Node[]; readonly all: readonly T[] };
  const asking = (node: Node) => node.all.some((bot) => stateOf.get(bot) === "asking");
  const node = ({ thread, children }: BotTreeNode<T>): Node => {
    const below = children
      .map(node)
      .sort(
        (left, right) =>
          Number(asking(right)) - Number(asking(left)) || byTitle(left.bot, right.bot),
      );
    const all = below.flatMap((child) => child.all);
    if (thread) return { bot: thread, children: below, all: [thread, ...all] };
    // A department with no lead reads as its first bot, by name.
    const head = below.reduce((first, child) =>
      byTitle(child.bot, first.bot) < 0 ? child : first,
    );
    return {
      bot: head.bot,
      children: [...head.children, ...below.filter((child) => child !== head)],
      all: [head.bot, ...all.filter((bot) => bot !== head.bot)],
    };
  };
  const isHot = (each: Node) => each.all.some(hot);
  const units = buildBotTree([...bots].sort(byTitle), input.grouping).map(node);
  units.sort(
    (left, right) =>
      Number(right.bot.pinnedAt != null) - Number(left.bot.pinnedAt != null) ||
      Number(asking(right)) - Number(asking(left)) ||
      byTitle(left.bot, right.bot),
  );

  const entries: ForkBotsTabEntry<T>[] = [];
  const quiet = (key: string, folded: readonly T[], depth: number) => {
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
  const list = ({ bot, children, all }: Node, depth: number) => {
    const key = keyOf(bot);
    const expanded = input.open.has(key);
    const counted = expanded ? [bot] : all;
    const shownOwned = expanded ? owned(bot) : waitingOwned(bot);
    entries.push({
      kind: "bot",
      key,
      thread: bot,
      state: stateOf.get(bot)!,
      depth,
      expanded,
      expandable: owned(bot).length > 0 || children.length > 0,
      owned: owned(bot),
      hiddenOwned: owned(bot).length - shownOwned.length,
      inboxCount: counted.reduce((sum, each) => sum + inboxCount(each), 0),
      due: counted.some((each) => !away(each) && botAsksDue(each, input.nowMs)),
      away: away(bot),
      divider: depth === 0 && entries.length > 0,
    });
    // A collapsed bot still lists what the bots under it wait on the user for.
    const below = expanded ? [] : all.filter((each) => each !== bot).flatMap(waitingOwned);
    for (const thread of [...shownOwned, ...below])
      entries.push({ kind: "owned", key: keyOf(thread), thread, depth: depth + 1 });
    if (!expanded) return;
    const hidden = children.filter((child) => !input.showAll && !isHot(child));
    for (const child of children)
      if (input.revealed.has(key) || !hidden.includes(child)) list(child, depth + 1);
    quiet(
      key,
      hidden.flatMap((child) => child.all),
      depth + 1,
    );
  };

  const topRevealed = input.revealed.has(FORK_BOTS_TAB_TOP_QUIET);
  const quietUnits = units.filter((unit) => !input.showAll && !isHot(unit));
  for (const unit of units) if (!quietUnits.includes(unit)) list(unit, 0);
  quiet(
    FORK_BOTS_TAB_TOP_QUIET,
    quietUnits.flatMap((unit) => unit.all),
    0,
  );
  if (topRevealed) for (const unit of quietUnits) list(unit, 0);

  // An unread reply alone keeps the row bold but does not need the user.
  const needsYou = bots.filter(
    (bot) =>
      stateOf.get(bot) === "asking" ||
      stateOf.get(bot) === "failed" ||
      inboxCount(bot) > 0 ||
      waitingOwned(bot).length > 0,
  );
  return {
    entries,
    needsYou,
    working: bots.some((bot) => botRowState(bot, input.nowMs) === "working"),
  };
}
