import { MessageId } from "@t3tools/contracts/baseSchemas";
import { randomUUID } from "../../platform/native.ts";
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  forkMakeBotInput,
  forkOwnerChoices,
  forkOwnerMenuEdit,
} from "@t3tools/client-runtime/thread-row-layout";

import { appAtomRegistry } from "../../state/registry.ts";
import { environmentThreadShells, threadEnvironment } from "../../state/threads.ts";

const liveThreads = () => appAtomRegistry.get(environmentThreadShells.threadShellsAtom);

/** fork: collab. The bots a thread's Bots submenu lists; the ones that own it are on. */
export const threadOwnerChoices = (thread: EnvironmentThreadShell) =>
  forkOwnerChoices(liveThreads(), thread);

/** Adds or removes the bot a Bots submenu id names. False for any other id. */
export function editThreadOwner(thread: EnvironmentThreadShell, menuId: string): boolean {
  const { environmentId, id: threadId } = thread;
  const live = appAtomRegistry.get(
    environmentThreadShells.threadShellAtom({ environmentId, threadId }),
  );
  if (menuId === "bot:make") {
    if (live && !live.botId)
      void runAtomCommand(appAtomRegistry, threadEnvironment.startTurn, {
        environmentId,
        input: forkMakeBotInput(threadId, live, MessageId.make(randomUUID())),
      });
    return true;
  }
  const edit = forkOwnerMenuEdit(menuId, live ?? thread);
  if (edit === null) return false;
  void runAtomCommand(appAtomRegistry, threadEnvironment.editOwner, {
    environmentId,
    input: { threadId, ...edit },
  });
  return true;
}
