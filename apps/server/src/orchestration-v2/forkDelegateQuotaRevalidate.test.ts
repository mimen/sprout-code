// fork: live-turn-guard
import { assert, describe, it } from "@effect/vitest";
import { RunAttemptId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { OrchestrationV2ProviderTurn } from "@t3tools/contracts/orchestrationV2";
import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type {
  ServerProviderUsageLimits,
  ServerProviderUsageWindow,
} from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import { applyUsageLimitsUpdate } from "@t3tools/provider-core/server/usageLimits";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Ref from "effect/Ref";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import * as ProviderInstanceRegistry from "../provider/ProviderInstanceRegistry.ts";
import * as ProviderRegistry from "../provider/ProviderRegistry.ts";
import * as DelegateLaunches from "./DelegateLaunches.ts";

const modelUsage: NonNullable<OrchestrationV2ProviderTurn["turnTokenUsage"]> = {
  usageStatus: "complete",
  usageScope: "main_agent",
  hasSubagents: false,
  inputTokens: 10,
  outputTokens: 5,
};

const usageWindow = (id: "session" | "weekly", usedPercent: number, resetsAt: DateTime.Utc) =>
  ({ id, kind: id, label: id, usedPercent, resetsAt: DateTime.formatIso(resetsAt) }) as const;

const usageLimitHarness = Effect.fn(function* (
  auth: ServerProvider["auth"],
  driver: "claudeAgent" | "codex" = "claudeAgent",
  initialUsage?: ServerProviderUsageLimits,
) {
  const instanceId = ProviderInstanceId.make(driver);
  const changes = yield* PubSub.unbounded<ReadonlyArray<ServerProvider>>();
  const snapshots = yield* Ref.make<ReadonlyArray<ServerProvider>>([]);
  const settle = TestClock.adjust("5 seconds");
  const publish = Effect.fn(function* (
    usageLimits?: (
      checkedAt: string,
      previous: ServerProviderUsageLimits | undefined,
    ) => ServerProviderUsageLimits | undefined,
  ) {
    const checkedAt = DateTime.formatIso(yield* DateTime.now);
    const usage = usageLimits
      ? usageLimits(checkedAt, (yield* Ref.get(snapshots))[0]?.usageLimits)
      : initialUsage;
    const snapshot = [
      {
        instanceId,
        driver: ProviderDriverKind.make(driver),
        enabled: true,
        installed: true,
        version: null,
        status: "ready",
        auth,
        checkedAt,
        models: [],
        slashCommands: [],
        skills: [],
        ...(usage && { usageLimits: usage }),
      },
    ] satisfies ReadonlyArray<ServerProvider>;
    yield* Ref.set(snapshots, snapshot);
    yield* PubSub.publish(changes, snapshot);
    yield* settle;
  });
  const context = yield* Layer.build(
    DelegateLaunches.layer.pipe(
      Layer.provide(ProviderInstanceRegistry.layerEmpty),
      Layer.provide(
        Layer.effect(
          ProviderRegistry.ProviderRegistry,
          Effect.gen(function* () {
            return {
              ...(yield* ProviderRegistry.ProviderRegistry),
              getProviders: Ref.get(snapshots),
              streamChanges: Stream.fromPubSub(changes),
            };
          }),
        ).pipe(Layer.provide(ProviderRegistry.layerEmpty)),
      ),
    ),
  );
  const launches = Context.get(context, DelegateLaunches.DelegateLaunches);
  yield* publish();
  const threadId = ThreadId.make("thread:quota-revalidate");
  return {
    report: (...windows: ReadonlyArray<ServerProviderUsageWindow>) =>
      publish((checkedAt) => ({ checkedAt, windows })),
    update: (...windows: ReadonlyArray<ServerProviderUsageWindow>) =>
      publish((checkedAt, previous) =>
        applyUsageLimitsUpdate({ previous, update: { windows }, checkedAt }),
      ),
    limitHit: Effect.fn(function* (model: string, resetAt: DateTime.Utc) {
      const failedAt = yield* DateTime.now;
      yield* launches.observe(
        instanceId,
        {
          id: "item:limit" as never,
          providerThreadId: null,
          startedAt: failedAt,
          updatedAt: failedAt,
          status: "failed",
          failure: {
            class: "usage_limit",
            code: "api_error_429",
            message: "Claude API rate limit reached.",
            retryable: false,
            resetAt: DateTime.formatIso(resetAt),
          },
        },
        { timedRetries: new Map(), model },
      );
      yield* settle;
      return failedAt;
    }),
    delegate: (model: string) =>
      launches
        .acquire(
          instanceId,
          threadId,
          RunAttemptId.make(`delegate-${model}`),
          { capacity: 1, release: Effect.void },
          model,
        )
        .pipe(
          Effect.flatMap((admission) => admission.valid),
          Effect.scoped,
          Effect.forkScoped,
        ),
    foreground: (model: string, startedAt: DateTime.Utc, turnTokenUsage = modelUsage) =>
      launches
        .finish(RunAttemptId.make("foreground"), true, {
          instanceId,
          model,
          turn: { startedAt, turnTokenUsage },
        })
        .pipe(Effect.andThen(settle)),
  };
});

describe("DelegateLaunches quota hold revalidation (#59725 / live M5 repro)", () => {
  it.effect(
    "releases a pooled custom-endpoint quota hold once a later foreground turn succeeds",
    () =>
      Effect.gen(function* () {
        const claude = yield* usageLimitHarness(
          {
            status: "authenticated",
            type: "customEndpoint",
            endpoint: "http://127.0.0.1:8317",
          },
          "claudeAgent",
          {
            checkedAt: "2026-12-24T17:30:00.000Z",
            unavailable: { reason: "unsupported" },
            windows: [],
          },
        );
        const failedAt = yield* claude.limitHit(
          "claude-opus-5-6",
          DateTime.add(yield* DateTime.now, { hours: 4 }),
        );
        const opusDelegate = yield* claude.delegate("claude-opus-5-6");
        const sonnetDelegate = yield* claude.delegate("claude-sonnet-5-6");

        // A turn that started at/before the failure or a local command must not lift the hold.
        yield* claude.foreground("claude-sonnet-5-6", failedAt);
        yield* claude.foreground("claude-sonnet-5-6", yield* DateTime.now, {
          ...modelUsage,
          outputTokens: 0,
          localCommand: true,
        });
        assert.isUndefined(sonnetDelegate.pollUnsafe());

        // A later foreground turn on another model narrows the hold to claude-opus-5-6.
        yield* claude.foreground("claude-sonnet-5-6", yield* DateTime.now);
        assert.isTrue(yield* Fiber.join(sonnetDelegate));
        assert.isUndefined(opusDelegate.pollUnsafe());

        // A later foreground turn on claude-opus-5-6 releases the remaining model hold.
        yield* claude.foreground("claude-opus-5-6", yield* DateTime.now);
        assert.isTrue(yield* Fiber.join(opusDelegate));
      }),
  );

  it.effect(
    "only releases an unreported hold on the failed model when usage is readable, never a reported one",
    () =>
      Effect.gen(function* () {
        const codex = yield* usageLimitHarness({ status: "authenticated" }, "codex");
        const session = DateTime.add(yield* DateTime.now, { hours: 2 });
        const weekly = DateTime.add(yield* DateTime.now, { days: 3 });
        yield* codex.report(usageWindow("session", 20, session), usageWindow("weekly", 80, weekly));
        yield* codex.limitHit("gpt-main", weekly);
        yield* codex.update(usageWindow("weekly", 100, weekly));
        const unreported = yield* codex.delegate("gpt-main");
        yield* codex.foreground("gpt-spark", yield* DateTime.now);
        assert.isUndefined(unreported.pollUnsafe());
        yield* codex.foreground("gpt-main", yield* DateTime.now);
        assert.isTrue(yield* Fiber.join(unreported));

        yield* codex.limitHit("gpt-main", weekly);
        yield* codex.report(
          usageWindow("session", 20, session),
          usageWindow("weekly", 100, weekly),
        );
        const reported = yield* codex.delegate("gpt-main");
        yield* codex.foreground("gpt-main", yield* DateTime.now);
        assert.isUndefined(reported.pollUnsafe());
        yield* codex.report(usageWindow("session", 20, session), usageWindow("weekly", 0, weekly));
        assert.isTrue(yield* Fiber.join(reported));
      }),
  );
});
