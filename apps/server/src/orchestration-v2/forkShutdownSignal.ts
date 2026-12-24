import * as Effect from "effect/Effect";
import type * as Scope from "effect/Scope";

export interface ShutdownSignal {
  readonly received: boolean;
}

/** Tracks SIGINT/SIGTERM within a scope so turn-start lanes stop claiming new runs immediately. */
export const watchShutdownSignal: Effect.Effect<ShutdownSignal, never, Scope.Scope> = Effect.gen(
  function* () {
    const signal = { received: false };
    const onSignal = () => {
      signal.received = true;
    };
    yield* Effect.acquireRelease(
      Effect.sync(() => {
        process.on("SIGINT", onSignal);
        process.on("SIGTERM", onSignal);
      }),
      () =>
        Effect.sync(() => {
          process.off("SIGINT", onSignal);
          process.off("SIGTERM", onSignal);
        }),
    );
    return signal;
  },
);
