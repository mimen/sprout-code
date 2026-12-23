import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  createForkInboxListAtoms,
  forkInboxBotNames,
  forkInboxHeld,
  viewForkInbox,
} from "@t3tools/client-runtime/state/fork-inbox-atoms";
import type {
  ForkInboxEntry,
  ForkInboxHistoryEntry,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import type { EnvironmentId } from "@t3tools/contracts";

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

/** Everything bots want from the user on every machine, without what this tab already answered. */
export function useForkInbox(staying: string | null = null) {
  const data = useAtomValue(atoms.inboxAtom);
  const session = useAtomValue(inboxSession.stateAtom);
  // The minute tick is a UTC time with its `Z` cut off.
  const nowMs = Date.parse(`${useNowMinute()}Z`);
  return viewForkInbox(data, session.closed, nowMs, forkInboxHeld(session, staying));
}

export function useForkInboxItem(entry: ForkInboxEntry | ForkInboxHistoryEntry | null) {
  return useEnvironmentQuery(
    entry === null || ("createdAt" in entry && entry.type === "wait")
      ? null
      : atoms.itemAtom(entry),
  );
}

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
