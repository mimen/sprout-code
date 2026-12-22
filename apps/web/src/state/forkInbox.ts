import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { forkBackgroundActions } from "@t3tools/client-runtime/state/fork-bots";
import {
  type ForkInboxEntry,
  type ForkInboxHistoryEntry,
  forkInboxReach,
  forkInboxVersionId,
  type ForkInboxUpdateEntry,
  splitForkInbox,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import type { EnvironmentId } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { Atom, AsyncResult, AtomRegistry } from "effect/reactivity";

import { useInboxSession } from "../components/inbox/inboxSession";
import { useNowMinute } from "../hooks/useNowMinute";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { forkBotsEnvironment, useForkBotsByKey } from "./forkBots";
import { environmentSummaries } from "./presentation";
import { useEnvironmentQuery } from "./query";
import { environmentThreadShells } from "./threads";

const listAtom = (environmentId: EnvironmentId) =>
  forkBotsEnvironment.inboxList({ environmentId, input: {} });

const inboxAtom = Atom.make((get) => {
  const entries: ForkInboxEntry[] = [];
  const updates: ForkInboxUpdateEntry[] = [];
  let more = 0;
  const machines = get(environmentSummaries.environmentsAtom).flatMap((machine) => {
    if (!machine.isEnabled) return [];
    const { environmentId } = machine;
    const result = get(listAtom(environmentId));
    const value = AsyncResult.getOrElse(result, () => null);
    for (const row of value?.rows ?? []) entries.push({ ...row, environmentId });
    for (const update of value?.updates ?? []) updates.push({ ...update, environmentId });
    more += value?.more ?? 0;
    const answered =
      result._tag === "Failure" ? Option.getOrUndefined(result.previousSuccess) : result;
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
  for (const thread of get(environmentThreadShells.threadShellsAtom)) {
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
    updates: updates.toSorted((left, right) => right.at.localeCompare(left.at)),
    more,
    reach: forkInboxReach(machines),
  };
});

/** Everything bots want from the user on every machine, without what this tab already answered. */
export function useForkInbox() {
  const { entries, updates, more, reach } = useAtomValue(inboxAtom);
  const closed = useInboxSession((state) => state.closed);
  // The minute tick is a UTC time with its `Z` cut off.
  const nowMs = Date.parse(`${useNowMinute()}Z`);
  const kept = closed.size
    ? entries.filter((entry) => !closed.has(forkInboxVersionId(entry)))
    : entries;
  return {
    ...splitForkInbox(kept, nowMs),
    updates: closed.size
      ? updates.filter((update) => !closed.has(inboxUpdateEntryId(update)))
      : updates,
    more,
    reach,
    nowMs,
  };
}

export const inboxUpdateEntryId = (update: ForkInboxUpdateEntry) =>
  forkInboxVersionId({ ...update, key: update.id });

export function useForkInboxItem(entry: ForkInboxEntry | ForkInboxHistoryEntry | null) {
  return useEnvironmentQuery(
    entry === null || ("createdAt" in entry && entry.type === "wait")
      ? null
      : forkBotsEnvironment.inboxItem({
          environmentId: entry.environmentId,
          input: { threadId: entry.threadId, key: entry.key },
        }),
  );
}

const historyAtom = Atom.make((get) => {
  const rows: ForkInboxHistoryEntry[] = [];
  let pending = false;
  for (const environmentId of get(environmentSummaries.connectedEnvironmentIdsAtom)) {
    const result = get(forkBotsEnvironment.inboxHistory({ environmentId, input: {} }));
    pending ||= result._tag === "Initial";
    for (const row of AsyncResult.getOrElse(result, () => null)?.rows ?? [])
      rows.push({ ...row, environmentId });
  }
  return { pending, rows: rows.toSorted((a, b) => b.closedAt.localeCompare(a.closedAt)) };
});
export const useForkInboxHistory = () => useAtomValue(historyAtom);

const settled = <A, E>(atom: Atom.Atom<AsyncResult.AsyncResult<A, E>>) =>
  Effect.runPromise(
    AtomRegistry.getResult(appAtomRegistry, atom, { suspendOnWaiting: true }).pipe(
      Effect.timeout("10 seconds"),
      Effect.orElseSucceed(() => null),
    ),
  );

/** Reads the list again, and resolves once it shows what was just done. */
export async function refreshForkInbox(environmentId: EnvironmentId) {
  const list = listAtom(environmentId);
  appAtomRegistry.refresh(list);
  await settled(list);
}

/** An entry's content, for something done to it from the list. */
export const readForkInboxItem = (entry: ForkInboxEntry) =>
  settled(
    forkBotsEnvironment.inboxItem({
      environmentId: entry.environmentId,
      input: { threadId: entry.threadId, key: entry.key },
    }),
  );

/** Names a bot by its brief, or by its thread while the briefs load. */
export function useInboxBots() {
  const bots = useForkBotsByKey();
  const shells = useAtomValue(environmentThreadShells.threadShellsAtom);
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

export const inboxThreadRef = (entry: Pick<ForkInboxEntry, "environmentId" | "threadId">) =>
  scopeThreadRef(entry.environmentId, entry.threadId);
