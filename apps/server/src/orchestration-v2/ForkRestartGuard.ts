import * as Effect from "effect/Effect";
import * as Option from "effect/Option";

import * as ServerConfig from "../config.ts";
import { isRestartContinuationDisabled } from "../forkLiveTurnGuard.ts";
import type * as ServerSettings from "../serverSettings.ts";

/** Settings as restart recovery reads them: unreadable on a server that must not resume threads. */
export const unlessRestartDisabled = ({
  getSettings,
}: ServerSettings.ServerSettingsService["Service"]) => ({
  getSettings: Effect.gen(function* () {
    const config = Option.getOrUndefined(yield* Effect.serviceOption(ServerConfig.ServerConfig));
    if (isRestartContinuationDisabled(config))
      return yield* Effect.fail("restart-continuation-disabled" as const);
    return yield* getSettings;
  }),
});
