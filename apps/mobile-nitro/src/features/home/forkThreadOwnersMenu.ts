import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { forkOwnerChoices, forkOwnerMenuEdit } from "@t3tools/client-runtime/thread-row-layout";

import { appAtomRegistry } from "../../state/registry.ts";
import { environmentThreadShells, threadEnvironment } from "../../state/threads.ts";

const liveThreads = () => appAtomRegistry.get(environmentThreadShells.threadShellsAtom);

/** fork: collab. The bots a thread's Owners submenu lists; the ones that own it are on. */
export const threadOwnerChoices = (thread: EnvironmentThreadShell) =>
  forkOwnerChoices(liveThreads(), thread);

/** Adds or removes the bot an Owners submenu id names. False for any other id. */
export function editThreadOwner(thread: EnvironmentThreadShell, menuId: string): boolean {
  const { environmentId, id: threadId } = thread;
  const live = appAtomRegistry.get(
    environmentThreadShells.threadShellAtom({ environmentId, threadId }),
  );
  const edit = forkOwnerMenuEdit(menuId, live ?? thread);
  if (edit === null) return false;
  void runAtomCommand(appAtomRegistry, threadEnvironment.editOwner, {
    environmentId,
    input: { threadId, ...edit },
  });
  return true;
}
