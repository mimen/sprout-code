import type { ComposerContextRecord } from "@t3tools/contracts/composerContext";
import { environmentThreadShells } from "./threads";
import { useAtomValue } from "@effect/atom-react";
import { botEnvironments, phoneBotAtoms } from "@t3tools/client-runtime/state/fork-bots-phone";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useState } from "react";
import { forkInbox } from "./fork-inbox";

type BotThread = Pick<EnvironmentThreadShell, "environmentId" | "botId">;

const atoms = phoneBotAtoms(
  (ref) => environmentThreadShells.threadShellAtom(ref),
  (get, environmentId) =>
    AsyncResult.getOrElse(get(forkInbox.list({ environmentId, input: {} })), () => null),
);
export const useForkBots = (threads: readonly BotThread[]) =>
  useAtomValue(atoms.files(botEnvironments(threads)));

export const forkBotOf = (thread: {
  readonly environmentId: EnvironmentId;
  readonly botId: string;
}) => atoms.bot(`${thread.environmentId}\n${thread.botId}`);

export function useForkBotRanking(threads: readonly BotThread[], held: boolean) {
  const ids = botEnvironments(threads);
  const lists = useAtomValue(atoms.lists(ids));
  const latest = useAtomValue(atoms.ranking(ids));
  const [shown, setShown] = useState(latest);
  if (shown !== latest && (!held || shown === "")) setShown(latest);
  return { ranked: shown, lists };
}

export function useForkBotMentions(records: readonly ComposerContextRecord[] | undefined) {
  return useAtomValue(atoms.mentions(records));
}
