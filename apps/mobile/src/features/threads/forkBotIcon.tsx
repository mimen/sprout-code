import { useAtomValue } from "@effect/atom-react";
import { forkBotSymbol } from "@t3tools/client-runtime/state/fork-bots-section";
import type { EnvironmentId, ForkBot } from "@t3tools/contracts";
import { Platform } from "react-native";

import { SymbolView } from "../../components/ui/AppSymbol";
import { forkBotOf } from "../../state/forkBots";

export function ForkBotIcon(props: {
  readonly bot: Pick<ForkBot, "icon" | "color"> | null;
  readonly size?: number;
}) {
  const symbol = forkBotSymbol(props.bot?.icon);
  return (
    <SymbolView
      // Android draws Tabler icons for a fixed set of names, so every bot is a robot there.
      name={
        symbol === undefined || Platform.OS === "android"
          ? "robot"
          : { ios: symbol, android: "build" }
      }
      size={props.size ?? 16}
      type="monochrome"
      {...(props.bot?.color === undefined
        ? { tintColorClassName: "accent-foreground-muted" }
        : { tintColor: props.bot.color })}
    />
  );
}

/** fork: bots. A bot listed with the user's threads keeps its own icon there. */
export function ForkThreadBotMark(props: {
  readonly environmentId: EnvironmentId;
  readonly botId: string;
}) {
  return <ForkBotIcon bot={useAtomValue(forkBotOf(props))} size={16} />;
}
