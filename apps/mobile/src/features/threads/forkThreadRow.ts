// fork: no-project-label, bots. What a row shows for a thread without a project, or for a bot.
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import {
  forkShownProject,
  forkThreadOwnerIds,
  type SidebarRowLayout,
} from "@t3tools/client-runtime/thread-row-layout";
import type { ComponentProps } from "react";

import { AppText } from "../../components/ui/AppText";
import { cn } from "../../lib/cn";
import type { ThreadRowItemContent } from "./thread-list-items";

type Titled = { readonly title: string; readonly isScratch?: true };

/** A project with a blank title only holds the icon's place, for a checkbox. */
export const forkContentProject = <Project extends Titled>(project: Project | null) =>
  project?.title ? forkShownProject(project) : project;

/** The row's layout. A slim row without a project hides the icon it would draw for one. */
export function forkRowLayout(row: {
  readonly rowLayout: SidebarRowLayout;
  readonly variant: string;
  readonly project: EnvironmentProject | null;
}): SidebarRowLayout {
  const { rowLayout } = row;
  if (row.variant === "card" || forkShownProject(row.project)) return rowLayout;
  return {
    ...rowLayout,
    hidden: [...rowLayout.hidden, { id: "projectIcon", form: null, key: "projectIcon" }],
  };
}

/** A bot's own icon takes the project's place on a card, so its row never shows two. */
export function forkBotIconInPlace(row: {
  readonly thread: EnvironmentThreadShell;
  readonly rowLayout: SidebarRowLayout;
  readonly project: EnvironmentProject | null;
  readonly selectionMode?: boolean;
  readonly outline?: unknown;
}): boolean {
  const holdsCheckbox = row.selectionMode === true && row.outline === undefined;
  return (
    Boolean(row.thread.botId) &&
    forkShownProject(row.project, holdsCheckbox) !== null &&
    (["top", "middle", "bottom"] as const).some((line) =>
      row.rowLayout[line].some((token) => token.id === "projectIcon"),
    )
  );
}

/** What a row says beyond upstream's: its bot, its owners, and no name for a missing project. */
export function forkRowContent(
  row: Parameters<typeof forkBotIconInPlace>[0] & { readonly preview?: boolean },
): Pick<ThreadRowItemContent, "botId" | "owners" | "ownersInteractive"> &
  Partial<Pick<ThreadRowItemContent, "project">> {
  const { thread, rowLayout } = row;
  const selecting = row.selectionMode === true;
  return {
    botId: forkBotIconInPlace(row) ? null : thread.botId,
    owners: rowLayout.hidden.some((token) => token.id === "owner")
      ? []
      : forkThreadOwnerIds(thread),
    ownersInteractive: !row.preview && !selecting,
    project: forkShownProject(row.project, selecting && row.outline === undefined),
  };
}

/** A status's words, or nothing for a compact one, which keeps them for screen readers. */
export const ForkWords = AppText;
export const ForkNoWords = (_words: ComponentProps<typeof AppText>) => null;

/** A bot row's title without the bot's icon, which goes beside it and takes some of its width. */
export const forkUnmarkedTitle = <Content extends { readonly titleClassName: string }>(
  content: Content,
) => ({ ...content, botId: null, titleClassName: cn(content.titleClassName, "shrink") });
