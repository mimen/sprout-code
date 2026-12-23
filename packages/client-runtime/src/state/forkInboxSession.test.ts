import { AtomRegistry } from "effect/reactivity";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import {
  createForkInboxSession,
  type ForkInboxOutcome,
  type ForkInboxSavedSubmission,
} from "./forkInboxSession.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const SENT: ForkInboxOutcome = { type: "sent" };

it("sends each answer once, takes back the last, and returns what did not go out", async () => {
  const sent: string[] = [];
  const registry = AtomRegistry.make();
  const session = createForkInboxSession({ registry, windowMs: 1_000 });
  const read = () => registry.get(session.stateAtom);
  const submit = (id: string, outcome: ForkInboxOutcome = SENT) =>
    session.submit({
      kind: "answer",
      label: id,
      closes: [id],
      dispatch: async () => {
        sent.push(id);
        return outcome;
      },
    });

  submit("kept");
  submit("undone");
  expect([...read().closed]).toEqual(["kept", "undone"]);
  expect(session.undoLatest()).toBe(true);
  expect(read()).toMatchObject({ returned: "undone" });
  submit("refused", { type: "refused", error: "This request changed or closed." });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(sent).toEqual(["kept", "refused"]);
  expect([...read().closed]).toEqual([]);
  expect(read().errors.get("refused")).toBe("This request changed or closed.");
  // Only an undo changes what is open to read.
  expect(read().returned).toBeNull();
  expect(session.undoLatest()).toBe(false);

  submit("leaving");
  session.flush();
  session.flush();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(sent).toEqual(["kept", "refused", "leaving"]);
  // Without a place to keep it, one that found no connection comes back with the reason.
  submit("offline", { type: "unreached", error: "Not connected." });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(read().errors.get("offline")).toBe("Not connected.");
});

/** A phone: a disk that outlives the app, a connection that comes and goes, a server that counts. */
function phone() {
  let disk: readonly ForkInboxSavedSubmission<string>[] = [];
  const network = { up: true, drops: false, open: new Set<string>() };
  const done: string[] = [];
  const attempts: string[] = [];
  const start = () => {
    const registry = AtomRegistry.make();
    let alive = true;
    const dispatch = async (job: string): Promise<ForkInboxOutcome> => {
      attempts.push(job);
      if (!network.up) return { type: "unreached", error: "Not connected." };
      // The server knows a repeated command and answers it from its receipt.
      if (!done.includes(job)) done.push(job);
      network.open.delete(job);
      return network.drops ? { type: "unknown", error: "Connection lost." } : SENT;
    };
    const session = createForkInboxSession<string>({
      registry,
      windowMs: 1_000,
      holding: {
        save: async (submissions) => {
          if (alive) disk = submissions;
        },
        reachable: () => network.up,
        replay: dispatch,
        stillOpen: (closes) => closes.some((id) => network.open.has(id)),
        retryMs: 5_000,
      },
    });
    return {
      session,
      state: () => registry.get(session.stateAtom),
      answer: (job: string) => {
        network.open.add(job);
        session.submit({
          kind: "answer",
          label: job,
          closes: [job],
          job,
          dispatch: () => dispatch(job),
        });
      },
      /** The system ends the app: nothing it had in memory happens any more. */
      kill: () => {
        alive = false;
        vi.clearAllTimers();
      },
    };
  };
  return { start, network, done, attempts, disk: () => disk };
}

it("sends what the app was closed on at the next start, and only once", async () => {
  const device = phone();
  const first = device.start();
  first.answer("a");
  await vi.advanceTimersByTimeAsync(200);
  first.kill();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(device.done).toEqual([]);

  const second = device.start();
  second.session.restore(device.disk());
  expect([...second.state().closed]).toEqual(["a"]);
  await vi.advanceTimersByTimeAsync(0);
  expect(device.done).toEqual(["a"]);
  expect(device.disk()).toEqual([]);
  device.start().session.restore(device.disk());
  await vi.advanceTimersByTimeAsync(20_000);
  expect(device.attempts).toEqual(["a"]);
});

it("keeps an answer through a lost connection, and can still take back one that never left", async () => {
  const device = phone();
  const app = device.start();
  device.network.up = false;
  app.answer("a");
  app.answer("b");
  await vi.advanceTimersByTimeAsync(1_000);
  expect(device.attempts).toEqual([]);
  expect(app.state().pending).toEqual([
    expect.objectContaining({ label: "a", held: true }),
    expect.objectContaining({ label: "b", held: true }),
  ]);
  expect([...app.state().closed]).toEqual(["a", "b"]);
  expect(app.session.undoLatest()).toBe(true);
  device.network.up = true;
  app.session.resume();
  await vi.advanceTimersByTimeAsync(0);
  expect(device.done).toEqual(["a"]);
  expect(app.state().pending).toEqual([]);
});

it("repeats an answer whose reply was lost as the same command, and never offers to undo it", async () => {
  const device = phone();
  const app = device.start();
  device.network.drops = true;
  app.answer("a");
  await vi.advanceTimersByTimeAsync(1_000);
  expect(app.state().pending).toEqual([]);
  expect(app.session.undoLatest()).toBe(false);
  expect(device.disk()).toMatchObject([{ job: "a", attempted: true }]);
  device.network.drops = false;
  await vi.advanceTimersByTimeAsync(5_000);
  expect(device.attempts).toEqual(["a", "a"]);
  expect(device.done).toEqual(["a"]);
  expect(device.disk()).toEqual([]);
  expect(app.state().errors.size).toBe(0);
});
