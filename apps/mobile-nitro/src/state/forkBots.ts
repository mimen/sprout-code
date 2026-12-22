import { useAtomValue } from "@effect/atom-react";
import { rankTypedBots } from "@t3tools/client-runtime/state/fork-bots-section";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ForkBot } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useState } from "react";
import { forkInbox } from "./forkInbox.ts";

type BotThread = Pick<EnvironmentThreadShell, "environmentId" | "botId">;

const listOf = (get: Atom.AtomContext, id: string) =>
  AsyncResult.getOrElse(
    get(forkInbox.list({ environmentId: id as EnvironmentId, input: {} })),
    () => null,
  );

const lookupAtom = Atom.family((environmentIds: string) =>
  Atom.make((get): ReadonlyMap<string, ForkBot> => {
    const bots = new Map<string, ForkBot>();
    for (const id of environmentIds.split(",").filter(Boolean))
      for (const bot of listOf(get, id)?.bots ?? []) bots.set(`${id}\n${bot.id}`, bot);
    return bots;
  }),
);
const botAtom = Atom.family((key: string) =>
  Atom.map(lookupAtom(key.slice(0, key.indexOf("\n"))), (bots) => bots.get(key) ?? null),
);
const rankingAtom = Atom.family((environmentIds: string) =>
  Atom.make((get) =>
    rankTypedBots(
      environmentIds
        .split(",")
        .filter(Boolean)
        .map((id) => ({ environmentId: id as EnvironmentId, typed: listOf(get, id)?.typed })),
    ).join("\n"),
  ),
);

const environmentsOf = (threads: readonly BotThread[]) =>
  [...new Set(threads.flatMap((thread) => (thread.botId ? [thread.environmentId] : [])))]
    .sort()
    .join(",");

/** Bot files by `environment\nbot`, for the environments these bot threads live in. */
export const useForkBots = (threads: readonly BotThread[]) =>
  useAtomValue(lookupAtom(environmentsOf(threads)));

export const useForkBot = (environmentId: EnvironmentId, botId: string) =>
  useAtomValue(botAtom(`${environmentId}\n${botId}`));

/** Keys of the bots the user types to most. The order seen first stays while `held`. */
export function useForkBotRanking(threads: readonly BotThread[], held: boolean): readonly string[] {
  const latest = useAtomValue(rankingAtom(environmentsOf(threads)));
  const [shown, setShown] = useState(latest);
  if (shown !== latest && (!held || shown === "")) setShown(latest);
  return shown.split("\n").filter(Boolean);
}
