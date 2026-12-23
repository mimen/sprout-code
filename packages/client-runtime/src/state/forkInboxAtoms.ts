import type { EnvironmentId, ForkBot, ThreadId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { Atom, AsyncResult, AtomRegistry } from "effect/reactivity";

import { type ForkInboxBriefingEntry, forkInboxBriefingId } from "./forkInboxBriefings.ts";
import { type createForkInboxAtoms, forkBackgroundActions } from "./forkBots.ts";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxHistoryEntry,
  forkInboxReach,
  type ForkInboxUpdateEntry,
  forkInboxVersionId,
  splitForkInbox,
} from "./forkInboxList.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import type { EnvironmentConnectionSummary } from "./presentation.ts";

type Queries = Pick<
  ReturnType<typeof createForkInboxAtoms>,
  "inboxList" | "inboxItem" | "inboxHistory" | "inboxBriefings"
>;

const byNewest = (left: { readonly at: string }, right: { readonly at: string }) =>
  right.at.localeCompare(left.at);

/** The Inbox of every machine as one list, from one bounded read of each. */
export function createForkInboxListAtoms(input: {
  readonly queries: Queries;
  readonly machinesAtom: Atom.Atom<readonly EnvironmentConnectionSummary[]>;
  readonly shellsAtom: Atom.Atom<readonly EnvironmentThreadShell[]>;
}) {
  const { queries } = input;
  const listAtom = (environmentId: EnvironmentId) =>
    queries.inboxList({ environmentId, input: {} });
  const itemAtom = (entry: ForkInboxEntry | ForkInboxHistoryEntry) =>
    queries.inboxItem({
      environmentId: entry.environmentId,
      input: { threadId: entry.threadId, key: entry.key },
    });

  const inboxAtom = Atom.make((get) => {
    const entries: ForkInboxEntry[] = [];
    const updates: ForkInboxUpdateEntry[] = [];
    const briefings: ForkInboxBriefingEntry[] = [];
    let more = 0;
    const machines = get(input.machinesAtom).flatMap((machine) => {
      if (!machine.isEnabled) return [];
      const { environmentId } = machine;
      const result = get(listAtom(environmentId));
      const value = AsyncResult.getOrElse(result, () => null);
      for (const row of value?.rows ?? []) entries.push({ ...row, environmentId });
      for (const update of value?.updates ?? []) updates.push({ ...update, environmentId });
      for (const row of value?.briefings ?? []) briefings.push({ ...row, environmentId });
      more += value?.more ?? 0;
      const answered =
        result._tag === "Failure" ? Option.getOrUndefined(result.previousSuccess) : result;
      // A server too old to have the list fails the read, and so counts as not reached.
      const failed =
        result._tag === "Failure" ||
        !(machine.connectionState === "connected" || machine.connectionState === "connecting");
      return [
        {
          environmentId,
          label: machine.environmentLabel,
          reachedAt: answered?._tag === "Success" ? answered.timestamp : undefined,
          answer: failed
            ? ("failed" as const)
            : value !== null && machine.connectionState === "connected"
              ? ("answered" as const)
              : ("pending" as const),
        },
      ];
    });
    // Work a bot's provider can only finish with the user lives in the thread, not in the index.
    for (const thread of get(input.shellsAtom)) {
      if (!thread.botId) continue;
      for (const action of forkBackgroundActions(thread))
        entries.push({
          environmentId: action.environmentId,
          threadId: action.threadId,
          botId: thread.botId,
          key: action.requestId,
          type: "wait",
          title: action.description ?? thread.title,
          category: "access",
          createdAt: action.createdAt ?? thread.updatedAt,
        });
    }
    return {
      entries,
      updates: updates.sort(byNewest),
      briefings: briefings.sort(byNewest),
      more,
      reach: forkInboxReach(machines),
    };
  });

  const historyAtom = Atom.make((get) => {
    const rows: ForkInboxHistoryEntry[] = [];
    const briefings: ForkInboxBriefingEntry[] = [];
    let pending = false;
    for (const { environmentId, connectionState } of get(input.machinesAtom)) {
      if (connectionState !== "connected") continue;
      const result = get(queries.inboxHistory({ environmentId, input: {} }));
      pending ||= result._tag === "Initial";
      const value = AsyncResult.getOrElse(result, () => null);
      for (const row of value?.rows ?? []) rows.push({ ...row, environmentId });
      for (const row of value?.briefings ?? []) briefings.push({ ...row, environmentId });
    }
    return {
      pending,
      rows: rows.sort((a, b) => b.closedAt.localeCompare(a.closedAt)),
      /** The latest finished report of each series. A client lists them with the rows. */
      briefings,
    };
  });

  /** One bot's past reports, read when someone looks at them. */
  const pastBriefingsAtom = Atom.family((key: string) => {
    const [environmentId, threadId] = JSON.parse(key) as [EnvironmentId, ThreadId];
    return Atom.make((get) => {
      const result = get(queries.inboxBriefings({ environmentId, input: { threadId } }));
      const rows = AsyncResult.getOrElse(result, () => null)?.briefings;
      return {
        pending: result._tag === "Initial",
        failed: result._tag === "Failure" && rows === undefined,
        briefings: (rows ?? []).map((row): ForkInboxBriefingEntry => ({ ...row, environmentId })),
      };
    });
  });

  /** The reads of a report's questions, by the ids it names them with. */
  const briefingItemsAtom = Atom.family((key: string) => {
    const [environmentId, threadId, ids] = JSON.parse(key) as [
      EnvironmentId,
      ThreadId,
      readonly string[],
    ];
    return Atom.make((get) =>
      ids.map((id) => get(queries.inboxItem({ environmentId, input: { threadId, key: id } }))),
    );
  });

  const settled = <A, E>(
    registry: AtomRegistry.AtomRegistry,
    atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>,
  ) =>
    Effect.runPromise(
      AtomRegistry.getResult(registry, atom, { suspendOnWaiting: true }).pipe(
        Effect.timeout("10 seconds"),
        Effect.orElseSucceed(() => null),
      ),
    );

  return {
    inboxAtom,
    historyAtom,
    itemAtom,
    pastBriefingsAtom: (bot: {
      readonly environmentId: EnvironmentId;
      readonly threadId: ThreadId;
    }) => pastBriefingsAtom(JSON.stringify([bot.environmentId, bot.threadId])),
    briefingItemsAtom: (briefing: ForkInboxBriefingEntry) =>
      briefingItemsAtom(
        JSON.stringify([briefing.environmentId, briefing.threadId, briefing.requests ?? []]),
      ),
    /** Reads the list again, and resolves once it shows what was just done. */
    async refresh(registry: AtomRegistry.AtomRegistry, environmentId: EnvironmentId) {
      const list = listAtom(environmentId);
      registry.refresh(list);
      await settled(registry, list);
    },
    /** An entry's content, for something done to it from the list. */
    readItem: (registry: AtomRegistry.AtomRegistry, entry: ForkInboxEntry) =>
      settled(registry, itemAtom(entry)),
  };
}
export type ForkInboxListAtoms = ReturnType<typeof createForkInboxListAtoms>;
export type ForkInboxData = Atom.Type<ForkInboxListAtoms["inboxAtom"]>;

export const forkInboxUpdateId = (update: ForkInboxUpdateEntry) =>
  forkInboxVersionId({ ...update, key: update.id });

/** The Inbox as this client shows it: without what it has already closed. */
export function viewForkInbox(
  { entries, updates, briefings, more, reach }: ForkInboxData,
  closed: ReadonlySet<string>,
  nowMs: number,
) {
  const kept = closed.size
    ? entries.filter((entry) => !closed.has(forkInboxVersionId(entry)))
    : entries;
  return {
    ...splitForkInbox(kept, nowMs),
    updates: closed.size
      ? updates.filter((update) => !closed.has(forkInboxUpdateId(update)))
      : updates,
    /** Unread reports. They ask nothing, so no count of what is open includes them. */
    briefings: closed.size
      ? briefings.filter((briefing) => !closed.has(forkInboxBriefingId(briefing)))
      : briefings,
    more,
    reach,
    nowMs,
  };
}
export type ForkInboxView = ReturnType<typeof viewForkInbox>;

/** The open entry a version id names, such as the one an undo brought back. */
export const forkInboxEntryOfVersion = (
  entries: readonly ForkInboxEntry[],
  version: string | null,
) =>
  version === null ? undefined : entries.find((entry) => forkInboxVersionId(entry) === version);

/**
 * What the Inbox can say of itself with nothing left in it. Only an answer from every machine makes
 * it clear.
 */
export function forkInboxStanding({
  open,
  updates,
  reach,
}: Pick<ForkInboxView, "open" | "updates" | "reach">): "open" | "loading" | "unreached" | "clear" {
  if (open.length > 0 || updates.length > 0) return "open";
  if (reach.unreached.length > 0) return "unreached";
  return reach.pending ? "loading" : "clear";
}

/** What opens once `closed` is done with: the most urgent one left. `open` comes ordered. */
export const forkInboxNext = <T extends ForkInboxEntry>(
  open: readonly T[],
  closed: ForkInboxEntry,
): T | undefined => open.find((entry) => forkInboxEntryId(entry) !== forkInboxEntryId(closed));

/** The entries before and after one, for moving through the list without answering. */
export function forkInboxNeighbors<T extends ForkInboxEntry>(
  order: readonly T[],
  current: ForkInboxEntry,
): { readonly previous: T | undefined; readonly next: T | undefined } {
  const at = order.findIndex((entry) => forkInboxEntryId(entry) === forkInboxEntryId(current));
  // One that has just left the list gives way to what is on top.
  if (at < 0) return { previous: undefined, next: order[0] };
  return { previous: order[at - 1], next: order[at + 1] };
}

/** Names a bot by its brief, or by its thread while the briefs load. */
export function forkInboxBotNames(
  bots: ReadonlyMap<string, ForkBot>,
  shells: readonly Pick<EnvironmentThreadShell, "environmentId" | "botId" | "title">[],
) {
  const titles = new Map<string, string>(
    shells.flatMap((thread) =>
      thread.botId ? [[`${thread.environmentId}\n${thread.botId}`, thread.title] as const] : [],
    ),
  );
  return {
    of: (key: string) => bots.get(key) ?? null,
    name: (key: string) =>
      bots.get(key)?.name ?? titles.get(key) ?? key.slice(key.indexOf("\n") + 1),
  };
}
export type ForkInboxBots = ReturnType<typeof forkInboxBotNames>;
