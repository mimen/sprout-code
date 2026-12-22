import { useAtomValue } from "@effect/atom-react";
import { rankTypedBots } from "@t3tools/client-runtime/state/fork-bots-section";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { EnvironmentId, ForkBot } from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useState } from "react";

import { forkInbox } from "./fork-inbox";

const botsLookupAtom = Atom.family((environmentIds: string) =>
  Atom.make((get) => {
    const lookup = new Map<string, ForkBot>();
    for (const id of environmentIds.split(",").filter(Boolean)) {
      const environmentId = id as EnvironmentId;
      const list = get(forkInbox.list({ environmentId, input: {} }));
      for (const bot of AsyncResult.getOrElse(list, () => null)?.bots ?? []) {
        lookup.set(`${environmentId}\n${bot.id}`, bot);
      }
    }
    return lookup;
  }),
);

/** fork: bots-tab. Each thread's bot file, read from the environments these threads live in. */
export function useForkBotsLookup(
  threads: ReadonlyArray<Pick<EnvironmentThreadShell, "environmentId" | "botId">>,
) {
  const environmentIds = [
    ...new Set(threads.flatMap((thread) => (thread.botId ? [thread.environmentId] : []))),
  ]
    .sort()
    .join(",");
  const lookup = useAtomValue(botsLookupAtom(environmentIds));
  return (thread: Pick<EnvironmentThreadShell, "environmentId" | "botId">) =>
    thread.botId ? (lookup.get(`${thread.environmentId}\n${thread.botId}`) ?? null) : null;
}

const botAtom = Atom.family((key: string) => {
  const environmentId = key.slice(0, key.indexOf("\n"));
  return Atom.make((get) => get(botsLookupAtom(environmentId)).get(key) ?? null);
});
/** One bot's file, for a row that draws a single bot. */
export const forkBotOf = (thread: {
  readonly environmentId: EnvironmentId;
  readonly botId: string;
}) => botAtom(`${thread.environmentId}\n${thread.botId}`);

const rankingAtom = Atom.family((environmentIds: string) =>
  Atom.make((get) =>
    rankTypedBots(
      environmentIds
        .split(",")
        .filter(Boolean)
        .map((id) => {
          const environmentId = id as EnvironmentId;
          const list = get(forkInbox.list({ environmentId, input: {} }));
          return { environmentId, typed: AsyncResult.getOrElse(list, () => null)?.typed };
        }),
    ).join("\n"),
  ),
);

/** Keys of the bots the user types to most. The order seen first stays while `held`. */
export function useForkBotRanking(
  threads: ReadonlyArray<Pick<EnvironmentThreadShell, "environmentId" | "botId">>,
  held: boolean,
): readonly string[] {
  const environmentIds = [
    ...new Set(threads.flatMap((thread) => (thread.botId ? [thread.environmentId] : []))),
  ]
    .sort()
    .join(",");
  const latest = useAtomValue(rankingAtom(environmentIds));
  const [shown, setShown] = useState(latest);
  if (shown !== latest && (!held || shown === "")) setShown(latest);
  return shown.split("\n").filter(Boolean);
}
