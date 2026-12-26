// oxlint-disable effecttsgo/node-builtin-import -- It drives Node's own watches.
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import { assert, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";

import { makeBeat, trackWatches } from "./forkWatchRevive.ts";

/** Watches that go deaf together and hear again once any watch opens, as Node's do on macOS. */
const fakeSystem = () => {
  let deaf = new WeakSet<object>();
  const open = new Map<NodeFS.FSWatcher, string>();
  const report = (path: string, name: string) => {
    for (const [watcher, watched] of open)
      if (watched === path && !deaf.has(watcher)) watcher.emit("change", "change", name);
  };
  const fs = {
    watch: ((path: string, options: unknown, listener?: unknown) => {
      const watcher = new NodeEvents.EventEmitter() as NodeFS.FSWatcher;
      watcher.close = () => {
        open.delete(watcher);
        watcher.emit("close");
      };
      watcher.on("change", (typeof options === "function" ? options : listener) as () => void);
      deaf = new WeakSet();
      open.set(watcher, path);
      return watcher;
    }) as typeof NodeFS.watch,
  };
  trackWatches(fs);
  return { fs, report, goDeaf: () => open.forEach((_, watcher) => deaf.add(watcher)) };
};

it.effect("brings silent watches back and reports what they missed", () =>
  Effect.gen(function* () {
    const { fs, report, goDeaf } = fakeSystem();
    const directory = yield* Effect.acquireRelease(
      Effect.sync(() => NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "watch-revive-"))),
      (path) => Effect.sync(() => NodeFS.rmSync(path, { recursive: true, force: true })),
    );
    const at = (name: string) => NodePath.join(directory, name);
    NodeFS.mkdirSync(at("sub"));
    for (const name of ["edited", "removed", "sub/inner", "old"])
      NodeFS.writeFileSync(at(name), "before");

    const flat: string[] = [];
    const deep: string[] = [];
    const closed: string[] = [];
    fs.watch(directory, (_, name) => void flat.push(String(name)));
    fs.watch(directory, { recursive: true }, (_, name) => void deep.push(String(name)));
    fs.watch(directory, (_, name) => void closed.push(String(name))).close();

    // Heard for the last time just after the files above were written, less the 2 s margin.
    const since = Math.ceil(NodeFS.statSync(at("old")).ctimeMs) + 1;
    yield* TestClock.setTime(since + 2_000);
    let service: string | undefined = "1";
    const beat = yield* makeBeat(
      (path, listener) => fs.watch(path, listener),
      (file) => {
        NodeFS.writeFileSync(file, "beat");
        report(NodePath.dirname(file), "beat");
      },
      Effect.sync(() => service),
    );
    assert.deepStrictEqual(yield* beat, { revived: false });

    goDeaf();
    const change = (path: string, make: () => void) => {
      do make();
      while (NodeFS.statSync(path).ctimeMs < since);
    };
    change(at("edited"), () => NodeFS.writeFileSync(at("edited"), "after"));
    change(at("sub/inner"), () => NodeFS.writeFileSync(at("sub/inner"), "after"));
    change(directory, () => {
      NodeFS.writeFileSync(at("removed"), "");
      NodeFS.rmSync(at("removed"));
    });

    const silentBeat = Effect.gen(function* () {
      const fiber = yield* Effect.forkChild(beat, { startImmediately: true });
      yield* TestClock.adjust("5 seconds");
      return yield* Fiber.join(fiber);
    });
    // Slow, then gone, then replaced.
    assert.deepStrictEqual(yield* silentBeat, { revived: false });
    service = undefined;
    assert.deepStrictEqual(yield* silentBeat, { revived: false });
    assert.deepStrictEqual(flat, []);
    service = "2";
    const revived = yield* silentBeat;
    assert.isTrue(revived.revived);

    const self = NodePath.basename(directory);
    assert.sameMembers(flat, [self, "edited"]);
    assert.sameMembers(deep, [self, "edited", "sub/inner"]);
    assert.deepStrictEqual(closed, []);

    report(directory, "old");
    assert.include(flat, "old");
    assert.deepStrictEqual(yield* beat, { revived: false });

    // Slow again: the replacement is now the one that is known.
    goDeaf();
    assert.deepStrictEqual(yield* silentBeat, { revived: false });
  }).pipe(Effect.scoped),
);
