import { forkBotSymbol } from "@t3tools/client-runtime/state/fork-bots-section";
import type { EnvironmentId, ForkBot } from "@t3tools/contracts";
import { Platform } from "nitro-ui-core";
import { useForkBot } from "../../state/forkBots.ts";
import { Icon } from "../../ui/Icon.tsx";
import { useTheme } from "../../ui/theme.ts";

export function ForkBotIcon(props: {
  readonly bot: Pick<ForkBot, "icon" | "color"> | null;
  readonly size?: number;
  readonly opacity?: number;
}) {
  const theme = useTheme();
  // Android maps a fixed set of symbols, so every bot is a robot there, as in apps/mobile.
  const symbol = Platform.OS === "android" ? undefined : forkBotSymbol(props.bot?.icon);
  return (
    <Icon
      name={symbol ?? "robot"}
      size={props.size ?? 16}
      color={props.bot?.color ?? theme.muted}
      opacity={props.opacity ?? 1}
    />
  );
}

/** A bot listed with the user's threads keeps its own icon there. */
export function ForkThreadBotMark(props: {
  readonly environmentId: EnvironmentId;
  readonly botId: string;
}) {
  return <ForkBotIcon bot={useForkBot(props.environmentId, props.botId)} />;
}
