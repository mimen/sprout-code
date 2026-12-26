// oxlint-disable effecttsgo/node-builtin-import -- It has to see the watches Node itself opens, whoever opens them.
import * as NodeChildProcess from "node:child_process";
import * as NodeEvents from "node:events";
import * as NodeFS from "node:fs";
import * as NodeModule from "node:module";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Clock from "effect/Clock";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schedule from "effect/Schedule";

/**
 * When macOS replaces `fseventsd`, every `fs.watch` in a Node process goes silent without an error.
 * They share one connection, which Node rebuilds when any watch opens or closes.
 */

const BEAT = Duration.seconds(30);
const HEARD_WITHIN = Duration.seconds(5);
/** File times can be coarser than the clock. */
const MARGIN_MS = 2_000;
const MAX_ENTRIES = 5_000;

interface Watched {
  readonly path: string;
  readonly recursive: boolean;
}
type Watch = (path: string, listener: () => void) => NodeFS.FSWatcher;

const watched = new Map<NodeEvents.EventEmitter, Watched>();

// The namespace import is read-only; this is the object it mirrors.
const builtin = process.getBuiltinModule("node:fs");

/** Remembers every watch this process opens from now on. */
export function trackWatches(fs: { watch: typeof NodeFS.watch } = builtin): void {
  const open = fs.watch as (...args: ReadonlyArray<unknown>) => NodeFS.FSWatcher;
  fs.watch = ((...args: ReadonlyArray<unknown>) => {
    const watcher = open(...args);
    const [path, options] = args;
    if (typeof path === "string") {
      const recursive =
        typeof options === "object" &&
        options !== null &&
        (options as NodeFS.WatchOptions).recursive === true;
      watched.set(watcher, { path: NodePath.resolve(path), recursive });
      watcher.once("close", () => watched.delete(watcher));
    }
    return watcher;
  }) as typeof NodeFS.watch;
  if (fs === builtin) NodeModule.syncBuiltinESMExports();
}

/** Names in the watched path that changed since then, as `fs.watch` would have reported them. */
async function changedSince({ path, recursive }: Watched, since: number): Promise<string[]> {
  const changed = (stats: NodeFS.Stats) => stats.ctimeMs >= since;
  const self = NodePath.basename(path);
  const root = await NodeFS.promises.stat(path).catch(() => undefined);
  if (root === undefined) return [self];
  if (!root.isDirectory()) return changed(root) ? [self] : [];
  // A removed entry leaves only its directory changed.
  const names = changed(root) ? [self] : [];
  const directories = [""];
  let seen = 0;
  for (const directory of directories) {
    const entries = await NodeFS.promises
      .readdir(NodePath.join(path, directory), { withFileTypes: true })
      .catch(() => []);
    for (const entry of entries) {
      if (++seen > MAX_ENTRIES) return names.includes(self) ? names : [self, ...names];
      const name = NodePath.join(directory, entry.name);
      const stats = await NodeFS.promises.lstat(NodePath.join(path, name)).catch(() => undefined);
      if (stats === undefined) continue;
      if (changed(stats)) names.push(name);
      if (recursive && entry.isDirectory()) directories.push(name);
    }
  }
  return names;
}

async function reportChanges(since: number): Promise<number> {
  let reported = 0;
  for (const [watcher, target] of Array.from(watched)) {
    for (const name of await changedSince(target, since)) {
      if (!watched.has(watcher)) break;
      // "rename" makes a listener look at the file again, whether it was written or removed.
      watcher.emit("change", "rename", name);
      reported++;
    }
  }
  return reported;
}

/** Which `fseventsd` runs now, or undefined between two of them. */
const serviceNow = Effect.callback<string | undefined>((resume) => {
  NodeChildProcess.execFile(
    "/usr/bin/pgrep",
    ["-x", "fseventsd"],
    { timeout: 5_000 },
    (_, stdout) => resume(Effect.succeed(stdout.trim() || undefined)),
  );
});

/** Checks once per call. The result says whether watches had to be brought back. */
export const makeBeat = (
  watch: Watch,
  write: (file: string) => void,
  service: Effect.Effect<string | undefined>,
) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const directory = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-watch-beat-"));
      let hear = () => {};
      const open = () => {
        const watcher = watch(directory, () => hear());
        watcher.on("error", () => {});
        // Its own file is never something a listener missed.
        watched.delete(watcher);
        return watcher;
      };
      return { directory, open, watcher: open(), onHeard: (next: () => void) => (hear = next) };
    }),
    (own) =>
      Effect.sync(() => {
        own.watcher.close();
        NodeFS.rmSync(own.directory, { recursive: true, force: true });
      }),
  ).pipe(
    Effect.flatMap((own) =>
      Effect.gen(function* () {
        let heardAt = yield* Clock.currentTimeMillis;
        let heardFrom = yield* service;
        let confirm = false;
        return Effect.gen(function* () {
          const wroteAt = yield* Clock.currentTimeMillis;
          const heard = yield* Effect.callback<boolean>((resume) => {
            own.onHeard(() => resume(Effect.succeed(true)));
            NodeFS.mkdirSync(own.directory, { recursive: true });
            write(NodePath.join(own.directory, "beat"));
          }).pipe(
            Effect.timeoutOrElse({
              duration: HEARD_WITHIN,
              orElse: () => Effect.succeed(false),
            }),
          );
          if (heard) {
            heardAt = wroteAt;
            if (confirm) heardFrom = yield* service;
            confirm = false;
            return { revived: false } as const;
          }
          // A service that is only slow still holds every watch, and reopening one would block this
          // process until it answers.
          const running = yield* service;
          if (running === undefined || running === heardFrom) return { revived: false } as const;
          confirm = true;
          const previous = own.watcher;
          own.watcher = own.open();
          previous.close();
          const reported = yield* Effect.promise(() => reportChanges(heardAt - MARGIN_MS));
          return { revived: true, watches: watched.size, reported } as const;
        });
      }),
    ),
  );

/** Keeps this process's file watches alive on macOS, the only system that loses them. */
export const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    if ((yield* HostProcess.Platform) !== "darwin") return;
    const beat = yield* makeBeat(
      (path, listener) => NodeFS.watch(path, listener),
      (file) => NodeFS.writeFileSync(file, "beat"),
      serviceNow,
    );
    yield* Effect.logInfo("file watches are checked", { watches: watched.size });
    yield* beat.pipe(
      Effect.tap((result) =>
        result.revived
          ? Effect.logWarning("file watches had stopped and were reopened", result)
          : Effect.void,
      ),
      Effect.catchCause((cause) => Effect.logWarning("file watch check failed", { cause })),
      Effect.repeat(Schedule.spaced(BEAT)),
      Effect.forkScoped,
    );
  }),
);
