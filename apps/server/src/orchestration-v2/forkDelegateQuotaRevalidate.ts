// fork: live-turn-guard -- revalidates a failed-turn quota hold once a later turn succeeds.
import type { OrchestrationV2ProviderTurn } from "@t3tools/contracts/orchestrationV2";
import type { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { ServerProviderUsageWindow } from "@t3tools/contracts/providerUsageLimits";
import type { ServerProvider } from "@t3tools/contracts/server";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";

export interface ForkServedTurn {
  readonly instanceId: ProviderInstanceId;
  readonly model: string;
  readonly turn: Pick<OrchestrationV2ProviderTurn, "startedAt"> & {
    readonly turnTokenUsage?: OrchestrationV2ProviderTurn["turnTokenUsage"];
  };
}

export interface ForkQuotaHoldLike {
  readonly model?: string | Pick<ServerProviderUsageWindow, "id" | "modelIds">;
  readonly probeUntil?: number;
  readonly candidateUntil?: number;
  readonly failed?: { readonly model: string | undefined };
  readonly auth: ServerProvider["auth"] | undefined;
  readonly at: number;
  readonly reset: number;
}

export interface ForkAccountLike<THold extends ForkQuotaHoldLike, TPressure = unknown> {
  quota?: THold;
  pressure: TPressure;
  readonly modelResets: Map<string, THold>;
  readonly pending: { readonly size: number };
}

/** A custom endpoint can pool several accounts, and an API key has no allowance to read. */
export function usageUnreadable({ auth, usageLimits }: ServerProvider): boolean {
  return (
    auth.type === "customEndpoint" ||
    !!auth.endpoint ||
    !usageLimits?.windows.length ||
    usageLimits.unavailable?.reason === "unsupported"
  );
}

/**
 * Revalidates a quota hold taken from a failed turn once a later foreground/delegate turn
 * starts after the failure and produces real model output.
 */
export const forkRevalidateQuotaHold = Effect.fn("DelegateLaunches.forkRevalidateQuotaHold")(
  function* <THold extends ForkQuotaHoldLike, TAccount extends ForkAccountLike<THold>>(input: {
    readonly served: ForkServedTurn;
    readonly now: number;
    readonly hasAccounts: boolean;
    readonly resolveAccount: (
      instanceId: ProviderInstanceId,
      model: string,
    ) => Effect.Effect<{
      readonly account: TAccount | undefined;
      readonly provider: ServerProvider | undefined;
    }>;
    readonly getProviderSnapshot: (
      instanceId: ProviderInstanceId,
    ) => Effect.Effect<ServerProvider | undefined>;
    readonly onModelReopened: (account: TAccount, now: number) => void;
    readonly onQuotaOpened: (account: TAccount, now: number) => void;
  }) {
    const { served, now } = input;
    const usage = served.turn.turnTokenUsage;
    if (
      !input.hasAccounts ||
      !served.turn.startedAt ||
      usage?.localCommand ||
      !usage?.outputTokens
    ) {
      return false;
    }
    const startedAt = DateTime.toEpochMillis(served.turn.startedAt);
    const { account, provider } = yield* input.resolveAccount(served.instanceId, served.model);
    if (!account) return false;
    const narrowed = account.modelResets.get(served.model);
    const reopened = narrowed?.failed !== undefined && startedAt > narrowed.at;
    if (reopened) {
      account.modelResets.delete(served.model);
      if (account.pending.size) input.onModelReopened(account, now);
    }
    const hold = account.quota;
    if (!hold?.failed || startedAt <= hold.at) return reopened;
    const failedModel = hold.failed.model;
    if (failedModel !== served.model) {
      const current = (yield* input.getProviderSnapshot(served.instanceId)) ?? provider;
      if (!current || !usageUnreadable(current)) return reopened;
      if (
        failedModel &&
        hold.reset > Math.max(now, account.modelResets.get(failedModel)?.reset ?? 0)
      ) {
        account.modelResets.set(failedModel, { ...hold, model: failedModel } as THold);
      }
    }
    delete account.quota;
    input.onQuotaOpened(account, now);
    return true;
  },
);

export const quotaRevalidator =
  <THold extends ForkQuotaHoldLike, TPressure, TAccount extends ForkAccountLike<THold, TPressure>>(
    accounts: ReadonlyMap<string, TAccount>,
    accountKey: (
      id: ProviderInstanceId,
    ) => Effect.Effect<{ readonly key: string; readonly provider: ServerProvider | undefined }>,
    launchKey: (key: string, model: string) => string,
    providers: { readonly getProviders: Effect.Effect<ReadonlyArray<ServerProvider>> } | undefined,
    onModelReopened: (account: TAccount, now: number) => void,
    transition: (
      state: TPressure,
      now: number,
      event: { readonly type: "quota-opened" },
    ) => TPressure,
  ) =>
  (served: ForkServedTurn, now: number) =>
    forkRevalidateQuotaHold({
      served,
      now,
      hasAccounts: accounts.size > 0,
      resolveAccount: (id, model) =>
        accountKey(id).pipe(
          Effect.map(({ key, provider }) => ({
            account: accounts.get(launchKey(key, model)),
            provider,
          })),
        ),
      getProviderSnapshot: (id) =>
        providers
          ? providers.getProviders.pipe(Effect.map((list) => list.find((p) => p.instanceId === id)))
          : Effect.undefined,
      onModelReopened,
      onQuotaOpened: (account, at) => {
        account.pressure = transition(account.pressure, at, { type: "quota-opened" });
      },
    });

export const forkServedTurn = (
  run: {
    readonly providerInstanceId: ProviderInstanceId;
    readonly modelSelection: { readonly model: string };
  },
  providerTurnId: string,
  rootTurn: (ForkServedTurn["turn"] & { readonly id: string }) | null,
): ForkServedTurn | undefined =>
  rootTurn?.id === providerTurnId
    ? { instanceId: run.providerInstanceId, model: run.modelSelection.model, turn: rootTurn }
    : undefined;
