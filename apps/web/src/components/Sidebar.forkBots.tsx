import { BotInboxBadge } from "./sidebar/ForkInboxBadge";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  type EnvironmentId,
  type ForkBot,
  isForkBotChatting,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useForkInboxCounts } from "./Sidebar.forkInbox";
import { T, useGT } from "gt-react";
import {
  BotIcon,
  CalendarClockIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  DoorOpenIcon,
  EyeIcon,
  EyeOffIcon,
  HistoryIcon,
  ListTreeIcon,
  MessageSquareIcon,
  NetworkIcon,
} from "lucide-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { createElement, lazy, Suspense, useState } from "react";

import { useLocalStorage } from "../hooks/useLocalStorage";
import { useNowMinute } from "../hooks/useNowMinute";
import { useClientSettings } from "../hooks/useSettings";
import { cn } from "../lib/utils";
import {
  useForkBot,
  useForkBotNextRuns,
  useForkBotRanking,
  refreshForkBotRanking,
  useForkBotsLookup,
  useForkBotsPrefetch,
  useStartForkBotSessions,
  startForkBotGroup,
  confirmForkBotSessions,
  availableBotSessions,
} from "../state/forkBots";
import { readLocalApi } from "../localApi";
import { readEnvironmentScope } from "../state/session";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import {
  type BotGrouping,
  type BotGroupView,
  type BotNotice,
  type BotSectionRow,
  type BotThread,
  type BotInboxCount,
  botRowState,
  resolveBotsSection,
  ownedThreadsByBot,
  botRails,
  type BotRail,
} from "@t3tools/client-runtime/state/fork-bots-section";
import type { SidebarListItem, SidebarListMarker } from "./Sidebar.logic";
import { ScheduledRelativeLabel } from "./settings/ScheduledRelativeLabel";
import { ForkBotRail } from "./sidebar/ForkBotRail";
import { type ForkBotRowView, forkBotRowItemClassName } from "./sidebar/forkBotRow";
import { RelativeTimeLabel } from "./sidebar/SidebarThreadRow";
import { SortableSidebarMarker } from "./sidebar/SidebarListMarkers";
import {
  FORK_BOT_DEFAULT_STORED_LAYOUT,
  forkBotStoredLayout,
  resolveSidebarRowLayout,
  type SidebarRowToken,
} from "./sidebar/sidebarRowLayout";
import { CollapsibleSectionHeader } from "./ui/collapsible-section-header";
import { Spinner } from "./ui/spinner";
import { Tooltip, TooltipPopup, TooltipTrigger } from "./ui/tooltip";

const BOTS_EXPANDED_KEY = "t3code:sidebar:bots-expanded";
const BOT_GROUPS_EXPANDED_KEY = "t3code:sidebar:bot-groups-expanded";
const BOT_GROUPS_REVEALED_KEY = "t3code:sidebar:bot-groups-revealed";
const BOTS_NEST_OWNED_KEY = "t3code:sidebar:bots-nest-owned";
const GroupKeys = Schema.Array(Schema.String);

const botGroupMarker = (key: string): SidebarListMarker => `bot-group:${key}`;
const botPlaceMarker = (key: string): SidebarListMarker => `bot-place:${key}`;

const DEFAULT_ROW_LAYOUT = resolveSidebarRowLayout({}, FORK_BOT_DEFAULT_STORED_LAYOUT);
const ROW_TOKENS = (["top", "middle", "bottom", "hidden"] as const).flatMap(
  (line) => DEFAULT_ROW_LAYOUT[line],
);
const namesBot = ({ id }: SidebarRowToken) => id === "botIcon" || id === "title" || id === "spacer";
/** A closed section names the user's usual bots and nothing else. */
const REGULAR_ROW_LAYOUT = {
  ...DEFAULT_ROW_LAYOUT,
  top: ROW_TOKENS.filter(namesBot),
  middle: [],
  bottom: [],
  hidden: ROW_TOKENS.filter((token) => !namesBot(token)),
};
const threadKeyOf = (thread: BotThread) =>
  scopedThreadKey(scopeThreadRef(thread.environmentId, thread.id));

/** An owned thread under its bot keeps its own status and drops the bot-only items. */
const OWNED_ROW_VIEW = {
  indent: 1,
  dimmed: false,
  urgent: true,
  status: null,
  item: () => null,
  tooltipLine: null,
} satisfies ForkBotRowView;

/**
 * `nestable` are the open threads that may move under their owning bot while nesting is on.
 * Only the ones the section actually lists leave their own sections, so none drops out of sight.
 */
export function useBotsSection(
  bots: readonly EnvironmentThreadShell[],
  routeThreadKey: string | null,
  nestable: readonly EnvironmentThreadShell[],
) {
  const [expanded, setExpanded] = useLocalStorage(BOTS_EXPANDED_KEY, true, Schema.Boolean);
  const [nestOwned, setNestOwned] = useLocalStorage(BOTS_NEST_OWNED_KEY, false, Schema.Boolean);
  const [showAll, setShowAll] = useState(false);
  const [expandedGroups, setExpandedGroups] = useLocalStorage(
    BOT_GROUPS_EXPANDED_KEY,
    [],
    GroupKeys,
  );
  const [revealedGroups, setRevealedGroups] = useLocalStorage(
    BOT_GROUPS_REVEALED_KEY,
    [],
    GroupKeys,
  );
  useForkBotsPrefetch();
  const grouping = useForkBotsLookup(bots);
  const nextRunAt = useForkBotNextRuns(bots);
  const layout = resolveSidebarRowLayout(
    forkBotStoredLayout(useClientSettings((settings) => settings.forkBotRowLayoutV2)),
    FORK_BOT_DEFAULT_STORED_LAYOUT,
  );
  // The minute tick is a UTC time with its `Z` cut off.
  const nowMs = Date.parse(`${useNowMinute()}Z`);
  const inboxCounts = useForkInboxCounts();
  const ranked = useForkBotRanking(bots, !expanded);
  const section = resolveBotsSection(bots, {
    ranked,
    inboxCounts,
    expanded,
    showAll,
    routeThreadKey,
    nowMs,
    grouping,
    expandedGroups: new Set(expandedGroups),
    revealedGroups: new Set(revealedGroups),
    owned: nestOwned ? ownedThreadsByBot(nestable) : undefined,
  });
  const groupHeaders = new Map<string, BotGroupView<EnvironmentThreadShell>>();
  const ownedViews = new Map<string, ForkBotRowView>();
  const places = new Map<string, BotPlace>();
  const rails = botRails(section.entries);
  const railByKey = new Map<string, BotRail>();
  const listItems = section.entries.map((entry, index): SidebarListItem => {
    if (entry.kind === "owned") {
      const key = threadKeyOf(entry.thread);
      ownedViews.set(key, {
        ...OWNED_ROW_VIEW,
        indent: entry.depth,
        rail: rails[index]!,
      });
      return { kind: "thread", key, section: "bots" };
    }
    if (entry.kind === "row" && entry.row.away) {
      // The thread's own row is in the thread lists, and a list takes each thread once.
      const marker = botPlaceMarker(threadKeyOf(entry.row.thread));
      places.set(marker, { row: entry.row, rail: rails[index]! });
      return { kind: "marker", marker };
    }
    if (entry.kind === "row") {
      railByKey.set(threadKeyOf(entry.row.thread), rails[index]!);
      return { kind: "thread", key: threadKeyOf(entry.row.thread), section: "bots" };
    }
    groupHeaders.set(botGroupMarker(entry.group.key), entry.group);
    return { kind: "marker", marker: botGroupMarker(entry.group.key) };
  });
  const toggleGroup = (key: string) =>
    setExpandedGroups((keys) =>
      keys.includes(key) ? keys.filter((open) => open !== key) : [...keys, key],
    );
  const toggleReveal = (key: string) =>
    setRevealedGroups((keys) =>
      keys.includes(key) ? keys.filter((shown) => shown !== key) : [...keys, key],
    );
  const nestedKeys = new Set(ownedViews.keys());
  const rowsByKey = new Map(section.rows.map((row) => [threadKeyOf(row.thread), row]));
  return {
    ...section,
    inboxCounts,
    inboxTotal: Array.from(inboxCounts.values()).reduce((sum, entry) => sum + entry.count, 0),
    threads: bots,
    /** The bots listed only here. */
    home: bots.filter((thread) => !isForkBotChatting(thread)),
    expanded,
    showAll,
    listItems,
    layout: expanded ? layout : REGULAR_ROW_LAYOUT,
    groupHeaders,
    places,
    groupsKey: `${nestOwned}\n${expandedGroups.join("\n")}\n\n${revealedGroups.join("\n")}`,
    nestOwned,
    toggleNestOwned: () => setNestOwned((value) => !value),
    /** A list with the threads nested here taken out. */
    withoutNested: (list: readonly EnvironmentThreadShell[]) =>
      nestedKeys.size === 0 ? list : list.filter((thread) => !nestedKeys.has(threadKeyOf(thread))),
    toggleGroup,
    toggleReveal,
    toggle: () => {
      if (!expanded) refreshForkBotRanking(bots);
      setExpanded(!expanded);
    },
    toggleShowAll: () => setShowAll((value) => !value),
    /** The bot-only parts of one bot thread's row. */
    rowView: (thread: EnvironmentThreadShell): ForkBotRowView => {
      const key = threadKeyOf(thread);
      const owned = ownedViews.get(key);
      if (owned) return owned;
      const inbox = inboxCounts.get(key) ?? { count: 0, overdue: false };
      const view = sidebarBotRow(thread, {
        row: rowsByKey.get(key),
        inbox,
        nowMs,
        grouping,
        nextRunAt,
        onToggleGroup: toggleGroup,
        onToggleReveal: toggleReveal,
      });
      // Closed, only a bot stopped on something the Inbox does not list says so.
      if (!expanded)
        return {
          ...view,
          status: null,
          urgent: view.urgent && inbox.count === 0,
          label: (
            <span className="min-w-0 truncate text-start text-sm text-sidebar-foreground">
              {thread.title}
            </span>
          ),
        };
      const rail = railByKey.get(key);
      return rail ? { ...view, rail } : view;
    },
  };
}

/** The tray's bottom edge; the rounded panel replaces a divider line. */
export function BotsEnd() {
  return (
    <SortableSidebarMarker
      marker="bots-end"
      data-testid="sidebar-bots-end"
      className="pointer-events-none mb-2 h-1.5 rounded-b-lg bg-sidebar-control-surface"
    />
  );
}

export function BotsHeader(props: { readonly section: ReturnType<typeof useBotsSection> }) {
  const { section } = props;
  const gt = useGT();
  const label = gt({ context: "sidebar section" })`Bots`;
  // The eye shows what the section shows now: open when every bot is listed, crossed out while quiet
  // bots are hidden. The tooltip names that state and what a click does.
  const showAllLabel = section.showAll
    ? gt({ context: "sidebar bots section" })`Showing all bots. Click to hide quiet ones`
    : gt({ context: "sidebar bots section" })`Quiet bots hidden. Click to show all`;
  const nestLabel = section.nestOwned
    ? gt({
        context: "sidebar bots section",
      })`Owned threads nest under their bots. Click to list them in place`
    : gt({
        context: "sidebar bots section",
      })`Owned threads listed in place. Click to nest them under their bots`;
  const mapLabel = gt({ context: "sidebar bots section" })`Open the bots map`;
  const sessionLabel = gt({ context: "sidebar bots section" })`Start /here with every bot`;
  const startSessions = useStartForkBotSessions();
  const navigate = useNavigate();
  const sessionTargets = availableBotSessions(section.threads, `${useNowMinute()}Z`);
  const startAllSessions = async () => {
    if (!(await confirmForkBotSessions(sessionTargets, "fleet"))) return;
    startSessions(sessionTargets);
    await navigate({ to: "/bots/questions" });
  };
  return (
    <SortableSidebarMarker
      marker="bots-header"
      data-testid="sidebar-bots-header"
      className="group/bots-header relative -mb-px flex items-center rounded-t-lg bg-sidebar-control-surface px-0.5 pt-0.5 pb-px"
    >
      <CollapsibleSectionHeader
        data-sidebar-row="shelf:bots"
        data-testid="sidebar-bots-shelf-toggle"
        onClick={section.toggle}
        expanded={section.expanded}
        accessory={
          <span
            className={cn(
              "inline-flex items-center justify-end gap-1.5 font-normal tabular-nums",
              section.expanded && "min-w-9",
            )}
          >
            {section.working ? <Spinner size="xs" /> : null}
            {section.expanded ? section.needsYouCount : null}
          </span>
        }
      >
        {label}
      </CollapsibleSectionHeader>
      {/* Beside the count and chevron, never under them, so opening the section twice in a row
          cannot land on a button. */}
      <span
        className={cn(
          "absolute inset-y-0 flex items-center",
          section.expanded
            ? "end-16"
            : "pointer-events-none end-12 opacity-0 transition-opacity group-any-hover/bots-header:pointer-events-auto group-any-hover/bots-header:opacity-100 group-has-[:focus-visible]/bots-header:pointer-events-auto group-has-[:focus-visible]/bots-header:opacity-100",
        )}
      >
        {sessionTargets.length > 0 ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={sessionLabel}
                  onClick={() => void startAllSessions()}
                  className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-sidebar-muted-foreground hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
                />
              }
            >
              <DoorOpenIcon className="size-3" />
            </TooltipTrigger>
            <TooltipPopup side="top">{sessionLabel}</TooltipPopup>
          </Tooltip>
        ) : null}
        <Tooltip>
          <TooltipTrigger
            render={
              <Link
                to="/bots/map"
                aria-label={mapLabel}
                className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-sidebar-muted-foreground hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
              />
            }
          >
            <NetworkIcon className="size-3" />
          </TooltipTrigger>
          <TooltipPopup side="top">{mapLabel}</TooltipPopup>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={nestLabel}
                aria-pressed={section.nestOwned}
                onClick={section.toggleNestOwned}
                className={cn(
                  "inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70",
                  section.nestOwned ? "text-sidebar-foreground" : "text-sidebar-muted-foreground",
                )}
              />
            }
          >
            <ListTreeIcon className="size-3" />
          </TooltipTrigger>
          <TooltipPopup side="top">{nestLabel}</TooltipPopup>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger
            render={
              <button
                type="button"
                aria-label={showAllLabel}
                aria-pressed={section.showAll}
                onClick={section.toggleShowAll}
                className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-sidebar-muted-foreground hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/70"
              />
            }
          >
            {section.showAll ? <EyeIcon className="size-3" /> : <EyeOffIcon className="size-3" />}
          </TooltipTrigger>
          <TooltipPopup side="top">{showAllLabel}</TooltipPopup>
        </Tooltip>
      </span>
    </SortableSidebarMarker>
  );
}

interface BotPlace {
  readonly row: BotSectionRow<EnvironmentThreadShell>;
  readonly rail: BotRail;
}

/** Holds a bot's place among the bots while its thread sits with the user's threads. */
export function BotChatPlace(props: {
  readonly marker: SidebarListMarker;
  readonly place: BotPlace;
  readonly onToggle: (name: string) => void;
  readonly onOpenThread: (threadRef: ScopedThreadRef) => void;
}) {
  const { row, rail } = props.place;
  const { thread, group } = row;
  const gt = useGT();
  const bot = useForkBot(thread.environmentId, thread.botId);
  const label = gt({ context: "sidebar bots section" })`In your threads while you chat`;
  const indent = row.depth;
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid="sidebar-bot-place"
      className={forkBotRowItemClassName({ indent })}
    >
      <ForkBotRail
        bot={{
          indent,
          rail,
          toggle: group && <BotGroupToggle group={group} onToggle={props.onToggle} />,
        }}
      />
      <div className="flex h-7 items-center gap-1 rounded-md px-2.5 hover:bg-sidebar-row-hover">
        {group && indent === 0 ? (
          <BotGroupToggle group={group} onToggle={props.onToggle} />
        ) : row.gutter ? (
          <span aria-hidden className="size-3 shrink-0" />
        ) : null}
        <button
          type="button"
          data-sidebar-row={props.marker}
          data-sidebar-parent="shelf:bots"
          onClick={() => props.onOpenThread(scopeThreadRef(thread.environmentId, thread.id))}
          className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm text-start text-sidebar-foreground opacity-55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <ForkBotIcon bot={bot} />
          <span className="min-w-0 truncate text-sm font-medium">
            {group?.label ?? thread.title}
          </span>
          <Tooltip>
            <TooltipTrigger
              render={<span role="img" aria-label={label} className="inline-flex shrink-0" />}
            >
              <MessageSquareIcon aria-hidden className="size-3" />
            </TooltipTrigger>
            <TooltipPopup side="top">{label}</TooltipPopup>
          </Tooltip>
        </button>
        {group && !group.open ? (
          <>
            <BotInboxBadge {...group.inbox} />
            <BotGroupSignal group={group} />
          </>
        ) : null}
      </div>
    </SortableSidebarMarker>
  );
}

// All lucide icons load as one chunk, only once a bot names an icon.
const LucideBotIcon = lazy(() =>
  import("../lib/lucideIconByName").then(({ lucideIconByName }) => ({
    default: function LucideBotIcon(props: { name: string; className: string }) {
      return createElement(lucideIconByName(props.name) ?? BotIcon, { className: props.className });
    },
  })),
);

export function ForkBotIcon(props: {
  readonly bot: Pick<ForkBot, "icon" | "color"> | null;
  readonly className?: string;
}) {
  const className = cn("size-3.5 shrink-0", props.className);
  const icon = props.bot?.icon;
  return (
    <span
      aria-hidden
      className={cn("inline-flex shrink-0", props.bot?.color === undefined && "text-icon-muted")}
      style={props.bot?.color === undefined ? undefined : { color: props.bot.color }}
    >
      {icon === undefined ? (
        <BotIcon className={className} />
      ) : (
        <Suspense fallback={<BotIcon className={className} />}>
          <LucideBotIcon name={icon} className={className} />
        </Suspense>
      )}
    </span>
  );
}

function SidebarBotIcon(props: {
  readonly environmentId: EnvironmentId;
  readonly botId: string | null;
}) {
  return <ForkBotIcon bot={useForkBot(props.environmentId, props.botId)} />;
}

const NOTICE_DOT_CLASS = {
  asking: "bg-warning",
  replied: "bg-primary",
  failed: "bg-error",
} satisfies Record<BotNotice, string>;

function BotFailedStatus() {
  const gt = useGT();
  return (
    <span className="inline-flex items-center gap-1 font-medium text-error-foreground">
      <CircleAlertIcon aria-hidden className="size-3.5 shrink-0" />
      <span data-status-text>{gt({ context: "thread status" })`Failed`}</span>
    </span>
  );
}

export { BotInboxBadge };

function SidebarBotLastRun(props: { readonly timestamp: string | null }) {
  if (props.timestamp === null) return null;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <HistoryIcon aria-hidden className="size-3 shrink-0 stroke-muted-foreground" />
      <div className="min-w-0 truncate text-foreground/75">
        <T>
          Last run <RelativeTimeLabel timestamp={props.timestamp} />
        </T>
      </div>
    </div>
  );
}

function BotGroupChevron(props: { readonly open: boolean }) {
  return (
    <ChevronRightIcon
      aria-hidden
      className={cn(
        "size-3 shrink-0 text-sidebar-muted-foreground transition-transform",
        props.open && "rotate-90",
      )}
    />
  );
}

/** Opens or closes the bots under a bot's row, without opening its thread. */
function BotGroupToggle(props: {
  readonly group: BotGroupView<BotThread>;
  readonly onToggle: (key: string) => void;
}) {
  const { group } = props;
  return (
    <button
      type="button"
      aria-label={group.label}
      aria-expanded={group.open}
      onClick={(event) => {
        event.stopPropagation();
        props.onToggle(group.key);
      }}
      onKeyDown={(event) => event.stopPropagation()}
      className="-m-1 inline-flex cursor-pointer rounded-sm p-1 hover:bg-sidebar-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <BotGroupChevron open={group.open} />
    </button>
  );
}

const GROUP_NOTICE_LIMIT = 4;

/** A collapsed group's spinner, and a dot for each member waiting on the user or failed. */
function BotGroupSignal(props: { readonly group: BotGroupView<BotThread> }) {
  const { group } = props;
  if (!group.working && group.notices.length === 0) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      {group.working ? <Spinner size="xs" tone="muted" /> : null}
      {group.notices.length > 0 ? (
        <span aria-hidden className="inline-flex items-center gap-0.5">
          {group.notices.slice(0, GROUP_NOTICE_LIMIT).map((notice, index) => (
            <span
              // oxlint-disable-next-line react/no-array-index-key -- dots carry no identity of their own
              key={index}
              className={cn("size-1.5 rounded-full", NOTICE_DOT_CLASS[notice])}
            />
          ))}
        </span>
      ) : null}
    </span>
  );
}

/** Shows or hides one open group's quiet members; the section's Show all covers every group. */
function BotGroupRevealButton(props: {
  readonly group: BotGroupView<BotThread>;
  readonly onToggle: (name: string) => void;
  readonly className?: string;
}) {
  const gt = useGT();
  const { group } = props;
  const label = group.revealed
    ? gt`Showing all in ${{ group: group.label }}. Click to hide quiet ones`
    : gt`Quiet bots in ${{ group: group.label }} hidden. Click to show all`;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            aria-label={label}
            aria-pressed={group.revealed}
            onClick={(event) => {
              event.stopPropagation();
              props.onToggle(group.key);
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
            className={cn(
              "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              props.className,
            )}
          />
        }
      >
        {group.revealed ? <EyeIcon className="size-3.5" /> : <EyeOffIcon className="size-3.5" />}
      </TooltipTrigger>
      <TooltipPopup side="top">{label}</TooltipPopup>
    </Tooltip>
  );
}

export function BotGroupHeader(props: {
  readonly marker: SidebarListMarker;
  readonly group: BotGroupView<BotThread>;
  readonly onToggle: (name: string) => void;
  readonly onToggleReveal: (name: string) => void;
}) {
  const { group } = props;
  const bot = useForkBot(group.iconThread.environmentId, group.iconThread.botId);
  const gt = useGT();
  const startSessions = useStartForkBotSessions();
  const openMenu = async (event: React.MouseEvent<HTMLButtonElement>) => {
    const api = readLocalApi();
    if (!api) return;
    event.preventDefault();
    event.stopPropagation();
    const { environmentId } = group.iconThread;
    const clicked = await settlePromise(() =>
      api.contextMenu.show(
        [
          {
            id: "bot:here-group",
            label: gt`Start /here with group…`,
            disabled: !readEnvironmentScope(environmentId, AuthOrchestrationOperateScope),
          },
        ],
        { x: event.clientX, y: event.clientY },
        "mouse",
      ),
    );
    if (clicked._tag === "Success" && clicked.value === "bot:here-group")
      await startForkBotGroup(environmentId, { group: group.label }, startSessions);
  };
  return (
    <SortableSidebarMarker
      marker={props.marker}
      data-testid="sidebar-bot-group"
      className="group/bot-group relative -mb-px bg-sidebar-control-surface px-0.5 pb-px"
    >
      <button
        type="button"
        aria-expanded={group.open}
        onContextMenu={(event) => void openMenu(event)}
        onClick={() => props.onToggle(group.key)}
        className={cn(
          "flex h-7 w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-start text-sidebar-foreground hover:bg-sidebar-row-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          !group.open &&
            group.notices.length === 0 &&
            group.inbox.count === 0 &&
            !group.working &&
            "opacity-55",
        )}
      >
        <span className="inline-flex shrink-0 items-center gap-1">
          <BotGroupChevron open={group.open} />
          <ForkBotIcon bot={bot} />
        </span>
        <span className="min-w-0 truncate text-sm font-medium">{group.label}</span>
        {group.open ? null : <BotInboxBadge {...group.inbox} />}
        <span className="flex-1" />
        {group.open ? null : <BotGroupSignal group={group} />}
      </button>
      {/* A sibling of the header's button, which cannot hold another; shown on hover or focus. */}
      {group.canReveal ? (
        <BotGroupRevealButton
          group={group}
          onToggle={props.onToggleReveal}
          // Shown on hover, and always while the group shows its quiet bots, so that state is never hidden.
          className={cn(
            "absolute inset-y-0.5 end-2 px-1 opacity-0 group-hover/bot-group:opacity-100 focus-visible:opacity-100",
            group.revealed && "opacity-100",
          )}
        />
      ) : null}
    </SortableSidebarMarker>
  );
}

const TEXT_ITEM_CLASS_NAME =
  "min-w-0 max-w-max basis-0 grow-[100] truncate text-secondary-label text-xs";

/** What a bot row draws beyond an ordinary thread card: its own items, status, and dimming. */
export function sidebarBotRow(
  thread: BotThread,
  input: {
    readonly inbox: BotInboxCount;
    readonly row: BotSectionRow<BotThread> | undefined;
    readonly nowMs: number;
    readonly grouping: (thread: BotThread) => BotGrouping | null;
    readonly nextRunAt: (thread: BotThread) => string | null;
    readonly onToggleGroup: (name: string) => void;
    readonly onToggleReveal: (name: string) => void;
  },
): ForkBotRowView {
  const { row } = input;
  const { nowMs } = input;
  const state = row?.state ?? botRowState(thread, nowMs);
  const group = row?.group;
  const collapsed = group !== undefined && !group.open;
  const lastRun = thread.latestRun?.completedAt ?? thread.latestRun?.startedAt ?? null;
  const icon = <SidebarBotIcon environmentId={thread.environmentId} botId={thread.botId} />;
  const item = (token: SidebarRowToken) => {
    switch (token.id) {
      case "botIcon":
        if (group !== undefined && row?.depth === 0) {
          return (
            <span className="inline-flex shrink-0 items-center gap-1">
              <BotGroupToggle group={group} onToggle={input.onToggleGroup} />
              {icon}
            </span>
          );
        }
        // An ungrouped row keeps a chevron's width beside groups, so the icons line up.
        return row?.gutter ? (
          <span className="inline-flex shrink-0 items-center gap-1">
            <span aria-hidden className="size-3 shrink-0" />
            {icon}
          </span>
        ) : (
          icon
        );
      case "botAsks":
        return <BotInboxBadge {...(collapsed ? group.inbox : input.inbox)} />;
      case "botStatus":
        return thread.botReport?.status ? (
          <span className={TEXT_ITEM_CLASS_NAME}>{thread.botReport.status}</span>
        ) : null;
      case "botNextRun": {
        const next = input.nextRunAt(thread);
        return next === null ? null : (
          <span className="inline-flex shrink-0 items-center gap-1 text-secondary-label text-xs">
            <CalendarClockIcon aria-hidden className="size-3.5 shrink-0 text-icon-muted" />
            <ScheduledRelativeLabel value={next} />
          </span>
        );
      }
      case "botGroup": {
        const name = input.grouping(thread)?.group;
        return name === undefined ? null : <span className={TEXT_ITEM_CLASS_NAME}>{name}</span>;
      }
      // ponytail: "botHubReport" renders nothing until a hub report reaches the client.
      default:
        return null;
    }
  };
  return {
    label:
      group === undefined ? undefined : (
        <span className="min-w-0 truncate text-start text-sm font-medium text-foreground">
          {group.label}
        </span>
      ),
    indent: row?.depth ?? 0,
    toggle: group && <BotGroupToggle group={group} onToggle={input.onToggleGroup} />,
    dimmed: row?.dimmed ?? state === "quiet",
    urgent: state === "asking",
    status:
      collapsed && (group.working || group.notices.length > 0) ? (
        <BotGroupSignal group={group} />
      ) : state === "failed" ? (
        <BotFailedStatus />
      ) : state === "working" ? (
        <Spinner size="xs" tone="muted" />
      ) : group?.revealed ? (
        // A lead whose group shows its quiet bots says so where the time sits; hover offers the toggle.
        <EyeIcon aria-hidden className="size-3.5 text-muted-foreground" />
      ) : null,
    item,
    tooltipLine: <SidebarBotLastRun timestamp={lastRun} />,
    ...(group?.canReveal
      ? {
          hoverAction: (
            <BotGroupRevealButton
              group={group}
              onToggle={input.onToggleReveal}
              className="px-1.5"
            />
          ),
        }
      : {}),
  };
}
