import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  createForkInboxListAtoms,
  forkInboxBotNames,
  viewForkInbox,
} from "@t3tools/client-runtime/state/fork-inbox-atoms";
import type {
  ForkInboxEntry,
  ForkInboxHistoryEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import type { ForkInboxBriefingEntry } from "@t3tools/client-runtime/state/fork-inbox-briefings";
import { forkInboxBriefingRequests } from "@t3tools/client-runtime/state/fork-inbox-requests";
import type { EnvironmentId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { inboxSession } from "../components/inbox/inboxSession";
import { useNowMinute } from "../hooks/useNowMinute";
import { appAtomRegistry } from "../rpc/atomRegistry";
import { forkBotsEnvironment, useForkBotsByKey } from "./forkBots";
import { environmentSummaries } from "./presentation";
import { useEnvironmentQuery } from "./query";
import { environmentThreadShells } from "./threads";

const atoms = createForkInboxListAtoms({
  queries: forkBotsEnvironment,
  machinesAtom: environmentSummaries.environmentsAtom,
  shellsAtom: environmentThreadShells.threadShellsAtom,
});

const noPastReportsAtom = Atom.make({
  pending: false,
  failed: false,
  briefings: [] as readonly ForkInboxBriefingEntry[],
});

/** Everything bots want from the user on every machine, without what this tab already answered. */
export function useForkInbox() {
  const data = useAtomValue(atoms.inboxAtom);
  const closed = useAtomValue(inboxSession.stateAtom, (state) => state.closed);
  // The minute tick is a UTC time with its `Z` cut off.
  return viewForkInbox(data, closed, Date.parse(`${useNowMinute()}Z`));
}

export function useForkInboxItem(entry: ForkInboxEntry | ForkInboxHistoryEntry | null) {
  return useEnvironmentQuery(
    entry === null || ("createdAt" in entry && entry.type === "wait")
      ? null
      : atoms.itemAtom(entry),
  );
}

/** A report's questions as they stand, read while the report is on screen. */
export function useForkReportRequests(briefing: ForkInboxBriefingEntry) {
  const { open, snoozed, waiting } = useForkInbox();
  return forkInboxBriefingRequests(
    briefing,
    [...open, ...snoozed, ...waiting],
    useAtomValue(atoms.briefingItemsAtom(briefing)),
    useAtomValue(inboxSession.stateAtom),
  );
}

/** One bot's past reports, read while they are on screen. */
export const useForkPastReports = (
  bot: Pick<ForkInboxEntry, "environmentId" | "threadId"> | null,
) => useAtomValue(bot ? atoms.pastBriefingsAtom(bot) : noPastReportsAtom);

export const useForkInboxHistory = () => useAtomValue(atoms.historyAtom);

/** Reads the list again, and resolves once it shows what was just done. */
export const refreshForkInbox = (environmentId: EnvironmentId) =>
  atoms.refresh(appAtomRegistry, environmentId);

/** An entry's content, for something done to it from the list. */
export const readForkInboxItem = (entry: ForkInboxEntry) => atoms.readItem(appAtomRegistry, entry);

/** Names a bot by its brief, or by its thread while the briefs load. */
export function useInboxBots() {
  return forkInboxBotNames(
    useForkBotsByKey(),
    useAtomValue(environmentThreadShells.threadShellsAtom),
  );
}

export const inboxThreadRef = (entry: Pick<ForkInboxEntry, "environmentId" | "threadId">) =>
  scopeThreadRef(entry.environmentId, entry.threadId);
