import { forkBotSearchTeam, forkPaletteBots } from "@t3tools/client-runtime/state/fork-bot-search";
import { msg } from "gt-react";
import type { MessageResolver } from "../i18n/messages";
import type { CommandPaletteActionItem, CommandPaletteGroup } from "./CommandPalette.logic";

export function forkBotResults(
  items: readonly CommandPaletteActionItem[],
  query: string,
  resolve: MessageResolver,
): CommandPaletteGroup[] {
  const candidates = items.flatMap((item) => (item.forkBot ? [{ ...item.forkBot, item }] : []));
  const matches = forkPaletteBots(candidates, query);
  if (!matches?.length) return [];
  const bots = matches.flatMap(({ bot }) => (bot ? [bot] : []));
  const team =
    query.slice(1).trim() &&
    bots.length === matches.length &&
    matches.every(
      ({ item }) => item.threadRef?.environmentId === matches[0]?.item.threadRef?.environmentId,
    )
      ? forkBotSearchTeam(bots, matches.find(({ botParentName }) => botParentName)?.botParentName)
      : undefined;
  return [
    {
      value: "bots-search",
      label: team ? resolve(msg`${{ team }} bots`) : resolve(msg("Bots")),
      items: matches.map(({ item }) => (team ? { ...item, description: null } : item)),
    },
  ];
}

export function forkOpenBots(
  items: readonly CommandPaletteActionItem[],
  resolve: MessageResolver,
): CommandPaletteGroup[] {
  const open = items
    .filter((item) => item.forkBot?.openedAt)
    .sort((a, b) => (b.forkBot?.openedAt ?? "").localeCompare(a.forkBot?.openedAt ?? ""));
  return open.length ? [{ value: "open-bots", label: resolve(msg("Open bots")), items: open }] : [];
}
