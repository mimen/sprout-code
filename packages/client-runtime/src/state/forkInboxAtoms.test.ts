import { EnvironmentId, type ForkInboxRow, ThreadId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { expect, it } from "vite-plus/test";

import {
  createForkInboxListAtoms,
  forkInboxNeighbors,
  forkInboxStanding,
  viewForkInbox,
} from "./forkInboxAtoms.ts";
import { type ForkInboxEntry, forkInboxVersionId } from "./forkInboxList.ts";

const NOW = Date.parse("2027-01-11T12:00:00");
const row = (key: string, facts: Partial<ForkInboxRow> = {}): ForkInboxRow => ({
  key,
  threadId: ThreadId.make("bot"),
  botId: "bot",
  type: "question",
  title: key,
  category: "decision",
  createdAt: "2027-01-01T12:00:00.000Z",
  ...facts,
});

type Read = "answered" | "loading" | "failed" | readonly ForkInboxRow[];
type Machine = { readonly read: Read; readonly connection?: string; readonly enabled?: boolean };

const query = (read: Read) =>
  Atom.make(
    read === "loading"
      ? AsyncResult.initial(true)
      : read === "failed"
        ? AsyncResult.failure(Cause.die("Unknown request tag: fork.inbox.list"))
        : AsyncResult.success({ rows: read === "answered" ? [] : read, updates: [], more: 0 }),
  );

function inbox(machines: Readonly<Record<string, Machine>>) {
  const registry = AtomRegistry.make();
  const lists = new Map(Object.entries(machines).map(([id, { read }]) => [id, query(read)]));
  const atoms = createForkInboxListAtoms({
    queries: {
      inboxList: ({ environmentId }: { environmentId: string }) => lists.get(environmentId)!,
    } as never,
    machinesAtom: Atom.make(
      Object.entries(machines).map(([id, { connection, enabled }]) => ({
        environmentId: EnvironmentId.make(id),
        environmentLabel: id,
        connectionState: connection ?? "connected",
        isEnabled: enabled ?? true,
      })),
    ) as never,
    shellsAtom: Atom.make([]),
  });
  return viewForkInbox(registry.get(atoms.inboxAtom), new Set(), NOW);
}

it("calls itself clear only once every machine has answered", () => {
  const standing = (machines: Readonly<Record<string, Machine>>) =>
    forkInboxStanding(inbox(machines));
  expect(standing({ mini: { read: "answered" }, m5: { read: "answered" } })).toBe("clear");
  expect(standing({ mini: { read: "answered" }, m5: { read: "loading" } })).toBe("loading");
  // A server from before the list fails the read.
  expect(standing({ old: { read: "failed" } })).toBe("unreached");
  // A machine the user switched off is not waited for.
  expect(standing({ mini: { read: "answered" }, off: { read: "loading", enabled: false } })).toBe(
    "clear",
  );
  // An empty list read before the connection dropped says nothing about now.
  const dropped = inbox({
    mini: { read: "answered" },
    m5: { read: "answered", connection: "offline" },
  });
  expect(forkInboxStanding(dropped)).toBe("unreached");
  expect(dropped.reach.unreached).toMatchObject([{ label: "m5" }]);
  // What the others show stays, beside the machine that is missing.
  const partly = inbox({ mini: { read: [row("a")] }, m5: { read: "failed" } });
  expect(forkInboxStanding(partly)).toBe("open");
  expect(partly.reach.unreached).toHaveLength(1);
});

it("steps through the list without skipping", () => {
  const { open } = inbox({
    mini: {
      read: [
        row("whenever"),
        row("today", { due: "2027-01-11" }),
        row("week", { due: "2027-01-13" }),
      ],
    },
  });
  const [today, week, whenever] = open as [ForkInboxEntry, ForkInboxEntry, ForkInboxEntry];
  expect(open.map(({ key }) => key)).toEqual(["today", "week", "whenever"]);
  expect(forkInboxNeighbors(open, week)).toEqual({ previous: today, next: whenever });
  expect(forkInboxNeighbors(open, today).previous).toBeUndefined();
  // Nothing below the last one: it never wraps to what the user passed over.
  expect(forkInboxNeighbors(open, whenever)).toEqual({ previous: week, next: undefined });
  expect(forkInboxNeighbors([week, whenever], today)).toEqual({ previous: undefined, next: week });
  // One closed from elsewhere gives way to the one below it, not to the top.
  expect(forkInboxNeighbors([today, whenever], week, 1)).toEqual({
    previous: today,
    next: whenever,
  });
  // Closing one version leaves the next version of the same entry in the list.
  const data = {
    entries: [{ ...week, version: "2" }],
    updates: [],
    more: 0,
    reach: { pending: false, unreached: [] },
  };
  const closed = new Set([forkInboxVersionId({ ...week, version: "1" })]);
  expect(viewForkInbox(data, closed, NOW).open).toHaveLength(1);
});
