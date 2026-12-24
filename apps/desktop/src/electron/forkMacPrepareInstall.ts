import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";

export interface ForkMacPrepareInstallDeps<E> {
  readonly autoUpdater: {
    readonly autoInstallOnAppQuit: boolean;
    on: (event: "update-downloaded", listener: () => void) => unknown;
    once: (event: "update-downloaded", listener: () => void) => unknown;
    removeListener: (event: "update-downloaded", listener: () => void) => unknown;
  };
  readonly native: {
    checkForUpdates: () => void;
    once: {
      (event: "update-downloaded", listener: () => void): unknown;
      (event: "update-not-available", listener: () => void): unknown;
      (event: "error", listener: (error: Error) => void): unknown;
    };
    removeListener: {
      (event: "update-downloaded", listener: () => void): unknown;
      (event: "update-not-available", listener: () => void): unknown;
      (event: "error", listener: (error: Error) => void): unknown;
    };
  };
  readonly failure: (cause: unknown) => E;
}

/**
 * Tracks macOS Squirrel staging alongside electron-updater's `autoInstallOnAppQuit`.
 * When `autoInstallOnAppQuit` is true, MacUpdater calls `native.checkForUpdates()` right
 * after emitting `update-downloaded`; calling it a second time from `prepareInstall` fails
 * with "The command is disabled and cannot be executed" while stopping running agents.
 */
export const createForkMacPrepareInstall = <E>(deps: ForkMacPrepareInstallDeps<E>) => {
  type Preparation = Deferred.Deferred<void, E>;
  let current: Preparation | undefined;
  let inFlight: Preparation | undefined;

  const start = (invokeNative = true) => {
    const native = deps.native;
    const staged = Deferred.makeUnsafe<void, E>();
    current = staged;
    inFlight = staged;
    const invalidate = () => {
      if (current === staged) current = undefined;
    };
    const cleanup = () => {
      if (inFlight === staged) inFlight = undefined;
      native.removeListener("update-downloaded", ready);
      native.removeListener("update-not-available", unavailable);
      native.removeListener("error", fail);
    };
    const ready = () => {
      cleanup();
      Deferred.doneUnsafe(staged, Effect.void);
    };
    const fail = (cause: unknown) => {
      cleanup();
      deps.autoUpdater.removeListener("update-downloaded", invalidate);
      invalidate();
      Deferred.doneUnsafe(staged, Effect.fail(deps.failure(cause)));
    };
    const unavailable = () => fail(new Error("The downloaded macOS update is unavailable."));
    deps.autoUpdater.once("update-downloaded", invalidate);
    native.once("update-downloaded", ready);
    native.once("update-not-available", unavailable);
    native.once("error", fail);
    if (invokeNative) {
      try {
        native.checkForUpdates();
      } catch (cause) {
        fail(cause);
      }
    }
    return staged;
  };

  deps.autoUpdater.on("update-downloaded", () => {
    if (deps.autoUpdater.autoInstallOnAppQuit) start(false);
  });

  return Effect.fn("ElectronUpdater.prepareInstall")(
    function* () {
      if (!current && inFlight) yield* Deferred.await(inFlight).pipe(Effect.ignore);
      yield* Deferred.await(current ?? start());
    },
    Effect.timeoutOrElse({
      duration: "45 seconds",
      orElse: () => Effect.fail(deps.failure(new Error("Timed out preparing the macOS update."))),
    }),
  );
};
