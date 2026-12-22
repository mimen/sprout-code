import { forkInboxRows } from "@t3tools/client-runtime/state/fork-bots";
import { forkInbox } from "../../state/fork-inbox";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { type EnvironmentId, isForkBotChatting, type ThreadId } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { useMemo } from "react";
import { Platform } from "react-native";

import { appAtomRegistry } from "../../state/atom-registry";
import { environmentThreadShells } from "../../state/threads";
import { useEnabledNavigationTabs } from "../layout/workspace/navigation-tabs";
import { useWorkspaceTabsSelector } from "../layout/workspace/WorkspaceTabsContext";
import { forkBotsTabThreads, type ForkBotsTabView } from "../layout/workspace/forkBotsTabState";
import type { WorkspaceSelectionCheck } from "../layout/workspace/workspace-tab-navigation";
import { forkBotsTabTreeThreads, forkBotsTabWaiting, resolveForkBotsTab } from "./forkBotsTabTree";

const NO_PENDING_TASKS: readonly never[] = [];

/** fork: bots-tab. Home's props for the tab it is drawn in. */
export function useForkBotsTabProps<
  Props extends {
    readonly threads: ReadonlyArray<EnvironmentThreadShell>;
    readonly pendingTasks: ReadonlyArray<unknown>;
    readonly searchQuery: string;
  },
>(props: Props): Props {
  const botsTab = useWorkspaceTabsSelector((state) => state.selectedTab === "bots") === true;
  const split = useEnabledNavigationTabs().includes("bots");
  const searching = props.searchQuery.trim().length > 0;
  const view: ForkBotsTabView = botsTab ? "bots" : split && !searching ? "chats" : "all";
  const threads = useMemo(() => forkBotsTabThreads(props.threads, view), [props.threads, view]);
  if (view === "all") return props;
  return { ...props, threads, ...(botsTab ? { pendingTasks: NO_PENDING_TASKS } : {}) };
}

const NO_THREADS: readonly never[] = [];

/** fork: bots-tab. The Waiting chip belongs to Chats; on Bots it counted finished bot runs. */
export function useForkWaitingSource<T>(threads: ReadonlyArray<T>): ReadonlyArray<T> {
  const botsTab = useWorkspaceTabsSelector((state) => state.selectedTab === "bots") === true;
  return botsTab ? NO_THREADS : threads;
}

/**
 * fork: bots-tab. iOS Chats returns to the chat opened last; a bot thread opened from Bots is
 * one of its chats only while the user chats with it; otherwise Chats opens on its list instead.
 */
export function forkChatsSelectionCheck(check: WorkspaceSelectionCheck): WorkspaceSelectionCheck {
  if (Platform.OS !== "ios") return check;
  return {
    ...check,
    thread: (selection) => {
      const thread = appAtomRegistry
        .get(
          environmentThreadShells.environmentThreadIndexAtom(
            selection.environmentId as EnvironmentId,
          ),
        )
        .get(selection.threadId as ThreadId);
      return check.thread(selection) && (thread?.botId == null || isForkBotChatting(thread));
    },
  };
}

const NO_KEYS: ReadonlySet<string> = new Set();

// An atom, so the tab bar re-renders when the count changes rather than on every thread update.
const needsYouCountAtom = Atom.make((get) => {
  const now = new Date().toISOString();
  const threads = forkBotsTabTreeThreads(get(environmentThreadShells.threadShellsAtom), now, null);
  return resolveForkBotsTab(threads, {
    grouping: () => null,
    inboxCount: forkInboxRows(threads, get(forkInbox.inboxAtom), Date.parse(now)).inboxCount,
    open: NO_KEYS,
    revealed: NO_KEYS,
    showAll: false,
    nowMs: Date.parse(now),
    waiting: forkBotsTabWaiting,
  }).needsYou.length;
});

/** fork: bots-tab. How many bots need the user, for the Bots tab's badge; 0 when the tab is off. */
export function useForkBotsBadge(): number {
  const count = useAtomValue(needsYouCountAtom);
  return useEnabledNavigationTabs().includes("bots") ? count : 0;
}
