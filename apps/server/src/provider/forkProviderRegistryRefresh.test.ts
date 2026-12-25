import { expect, it } from "@effect/vitest";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Scheduler from "effect/Scheduler";

import { forkRunSharedRefreshAll } from "./forkProviderRegistryRefresh.ts";

it.effect(
  "cannot strand refreshAllInFlightRef when an owner fiber is interrupted during claim-and-fork",
  () =>
    Effect.gen(function* () {
      const cacheGenerationRef = yield* Ref.make(0);
      const refreshAllInFlightRef = yield* Ref.make<
        Option.Option<{
          readonly completion: Deferred.Deferred<ReadonlyArray<ServerProvider>>;
          readonly generation: number;
        }>
      >(Option.none());
      const probedManifestUpdatedAt = yield* Ref.make<string | undefined>(
        "2026-01-01T00:00:00.000Z",
      );
      const liveSubsRef = yield* Ref.make<ReadonlyMap<ProviderInstanceId, string>>(new Map());
      const providersRef = yield* Ref.make<ReadonlyArray<ServerProvider>>([]);

      let probes = 0;
      const runRefresh = () =>
        forkRunSharedRefreshAll(
          [Effect.void, Effect.void, () => Effect.void],
          [cacheGenerationRef, refreshAllInFlightRef, probedManifestUpdatedAt],
          [
            {
              current: Effect.sync(() => {
                probes += 1;
                return { updatedAt: `2026-01-01T00:00:0${probes}.000Z` };
              }),
            },
            liveSubsRef,
            providersRef,
          ],
        );

      // Force frequent scheduler yields while interrupting repeated refresh owners.
      for (let i = 0; i < 20; i += 1) {
        const fiber = yield* Effect.forkChild(
          runRefresh().pipe(Effect.provideService(Scheduler.MaxOpsBeforeYield, 1)),
        );
        yield* Effect.yieldNow;
        yield* Fiber.interrupt(fiber);
      }

      // A subsequent refresh must complete cleanly instead of hanging on an unsettled Deferred.
      const providers = yield* runRefresh();
      expect(providers).toEqual([]);
      expect(Option.isNone(yield* Ref.get(refreshAllInFlightRef))).toBe(true);
    }),
);
