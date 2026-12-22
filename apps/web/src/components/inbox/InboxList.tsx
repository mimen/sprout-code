import { LegendList } from "@legendapp/list/react";
import {
  canSnoozeForkInboxEntry,
  forkInboxBotKey,
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxGrouping,
  type ForkInboxLine,
  forkInboxLines,
  type ForkInboxUpdateEntry,
  groupForkInbox,
  holdForkInboxLines,
  matchesForkInboxSearch,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import {
  AuthOrchestrationOperateScope,
  type ContextMenuItem,
  type EnvironmentId,
} from "@t3tools/contracts";
import { useGT, useMessages } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleCheckIcon,
  LayersIcon,
  MessageSquareIcon,
} from "lucide-react";
import { type KeyboardEvent, type MouseEvent, type ReactNode, useState } from "react";

import { useClientSettings } from "../../hooks/useSettings";
import { cn } from "../../lib/utils";
import { readLocalApi } from "../../localApi";
import type { useForkInbox, useInboxBots } from "../../state/forkInbox";
import { readEnvironmentScope } from "../../state/session";
import { requestCustomSnooze } from "../customSnoozeDialogStore";
import { ForkBotIcon } from "../Sidebar.forkBots";
import { pickSnoozePreset, resolveSnoozePresets, snoozeWakeLabel } from "../Sidebar.snooze";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { InboxDue, InboxKindIcon, InboxQuick, InboxWaiting, useInboxKinds } from "./InboxFacts";

type Bots = ReturnType<typeof useInboxBots>;
type Line = ForkInboxLine<ForkInboxEntry>;

const LINE = "flex w-full items-start gap-2.5 rounded-lg px-2.5 text-start";
const LIST_PADDING = { paddingTop: 6, paddingBottom: 12 } as const;
const FOCUS =
  "outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40";

/** One line of the Inbox, the same for what is open, put off, or closed. */
export function InboxLine(props: {
  icon: ReactNode;
  title: string;
  bot: string;
  selected?: boolean;
  closed?: boolean;
  end?: ReactNode;
  below?: ReactNode;
  onClick: () => void;
  onContextMenu?: ((event: MouseEvent<HTMLButtonElement>) => void) | undefined;
}) {
  return (
    <button
      type="button"
      data-inbox-line
      aria-current={props.selected || undefined}
      onClick={props.onClick}
      onContextMenu={props.onContextMenu}
      className={cn(
        LINE,
        FOCUS,
        "py-1.5 text-sm",
        props.selected ? "bg-accent" : "hover:bg-accent/50",
        props.closed && "opacity-60",
      )}
    >
      <span className="flex h-5 w-4 shrink-0 items-center justify-center text-muted-foreground">
        {props.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start gap-2">
          <span dir="auto" className="line-clamp-2 min-w-0 flex-1 font-medium wrap-anywhere">
            {props.title}
          </span>
          {props.end && (
            <span className="flex h-5 max-w-28 shrink-0 items-center text-xs">{props.end}</span>
          )}
        </span>
        <span className="mt-0.5 flex h-4 items-center gap-1.5 text-xs text-muted-foreground">
          <span dir="auto" className="min-w-0 flex-1 truncate">
            {props.bot}
          </span>
          {props.below}
        </span>
      </span>
    </button>
  );
}

function InboxEntryLine(props: {
  entry: ForkInboxEntry;
  bots: Bots;
  nowMs: number;
  selected: boolean;
  closed?: boolean | undefined;
  onSelect: (entry: ForkInboxEntry) => void;
  onContextMenu?:
    | ((entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
}) {
  const { entry, nowMs } = props;
  return (
    <InboxLine
      icon={<InboxKindIcon category={entry.category} via={entry.via} />}
      title={entry.title}
      bot={props.bots.name(forkInboxBotKey(entry))}
      selected={props.selected}
      closed={props.closed === true}
      end={
        props.closed ? (
          <CircleCheckIcon className="size-3.5 text-success-foreground" />
        ) : entry.due ? (
          <InboxDue due={entry.due} nowMs={nowMs} />
        ) : entry.waiting ? (
          <InboxWaiting waiting={entry.waiting} />
        ) : null
      }
      below={entry.quick && !props.closed ? <InboxQuick /> : null}
      onClick={() => props.onSelect(entry)}
      onContextMenu={
        props.closed || !props.onContextMenu
          ? undefined
          : (event) => props.onContextMenu!(entry, event)
      }
    />
  );
}

export function InboxHeading(props: { label: string; count: number; icon?: ReactNode }) {
  return (
    <div className="flex h-7 items-center gap-1.5 px-2.5 text-xs font-medium text-muted-foreground">
      {props.icon}
      <span className="min-w-0 flex-1 truncate">{props.label}</span>
      <span className="tabular-nums">{props.count}</span>
    </div>
  );
}

/** Up and Down walk the lines, as in any other list. */
export function walkInboxLines(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const lines = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-inbox-line]")];
  const at = lines.indexOf(event.target as HTMLElement);
  const next = lines[at + (event.key === "ArrowDown" ? 1 : -1)];
  if (at < 0 || !next) return;
  event.preventDefault();
  next.focus();
}

export function InboxList(props: {
  inbox: ReturnType<typeof useForkInbox>;
  bots: Bots;
  search: string;
  quickOnly: boolean;
  onQuickOnly: (quick: boolean) => void;
  grouping: ForkInboxGrouping;
  onGrouping: (grouping: ForkInboxGrouping) => void;
  selected: string | null;
  onSelect: (entry: ForkInboxEntry) => void;
  updates: readonly ForkInboxUpdateEntry[];
  updatesOpen: boolean;
  /** Without an update, opens all of them. */
  onUpdates: (update: ForkInboxUpdateEntry | null) => void;
  onSnooze: (entry: ForkInboxEntry, until: string) => void;
  onWake: (entry: ForkInboxEntry) => void;
  onTakeBack: (entry: ForkInboxEntry) => void;
  onOpenThread: (entry: ForkInboxEntry) => void;
  canOperate?: (environmentId: EnvironmentId) => boolean;
  /** What could not be read, under the list. */
  notice: ReactNode;
}) {
  const { inbox, bots, search, grouping } = props;
  const { nowMs } = inbox;
  const gt = useGT();
  const messages = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const kinds = useInboxKinds();
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [resting, setResting] = useState(false);
  const [held, setHeld] = useState<{ readonly view: string; readonly lines: readonly Line[] }>({
    view: "",
    lines: [],
  });

  const openEntryMenu = async (entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => {
    const api = readLocalApi();
    if (!api) return;
    event.preventDefault();
    event.stopPropagation();
    const canOperate = props.canOperate
      ? props.canOperate(entry.environmentId)
      : readEnvironmentScope(entry.environmentId, AuthOrchestrationOperateScope);
    const now = new Date();
    const snoozable = canSnoozeForkInboxEntry(entry);
    const presets = snoozable
      ? resolveSnoozePresets(now, timestampFormat, entry.environmentId, messages).filter(
          (preset) => preset.id !== "indefinite",
        )
      : [];
    const items: ContextMenuItem<string>[] = [];
    if (entry.snoozedUntil) {
      items.push({
        id: "wake",
        label: gt({ context: "verb, end a snooze now" })`Wake`,
        icon: "clock",
        detail: snoozeWakeLabel(entry.snoozedUntil, { now: now.toISOString() }, messages),
        disabled: !canOperate,
      });
    }
    if (snoozable) {
      items.push({
        id: "snooze",
        label: gt({ context: "verb, snooze the thread" })`Snooze`,
        icon: "clock",
        disabled: !canOperate,
        children: [
          ...presets.map((preset) => ({
            id: `snooze:${preset.id}`,
            label: preset.label,
            detail: preset.whenLabel,
            disabled: !canOperate,
          })),
          {
            id: "snooze:custom",
            label: gt`Custom…`,
            separatorBefore: presets.length > 0,
            disabled: !canOperate,
          },
        ],
      });
    }
    if (entry.startedThreadId) {
      items.push({
        id: "take-back",
        label: gt`Take back`,
        disabled: !canOperate,
      });
    }
    items.push({
      id: "open-thread",
      label: gt`Open thread`,
      icon: "message-square",
      separatorBefore: items.length > 0,
    });
    const clicked = await settlePromise(() =>
      api.contextMenu.show(items, { x: event.clientX, y: event.clientY }, "mouse"),
    );
    if (clicked._tag !== "Success" || clicked.value === null) return;
    if (clicked.value === "wake") {
      props.onWake(entry);
      return;
    }
    if (clicked.value === "take-back") {
      props.onTakeBack(entry);
      return;
    }
    if (clicked.value === "open-thread") {
      props.onOpenThread(entry);
      return;
    }
    if (clicked.value === "snooze:custom") {
      const choice = await requestCustomSnooze();
      if (choice) props.onSnooze(entry, choice.snoozedUntil);
      return;
    }
    if (clicked.value.startsWith("snooze:")) {
      const picked = pickSnoozePreset(
        presets,
        clicked.value.slice("snooze:".length),
        timestampFormat,
        entry.environmentId,
        messages,
      );
      if (picked) props.onSnooze(entry, picked.snoozedUntil);
    }
  };

  const quick = inbox.open.filter((entry) => entry.quick);
  const visible = (props.quickOnly ? quick : inbox.open).filter(
    (entry) =>
      search === "" || matchesForkInboxSearch(entry, bots.name(forkInboxBotKey(entry)), search),
  );
  const fresh = forkInboxLines(groupForkInbox(visible, grouping, nowMs), {
    nowMs,
    unfolded,
    fold: search === "",
  });
  // A view the user just changed is drawn at once; anything else waits for the pointer to leave.
  const view = JSON.stringify([grouping, props.quickOnly, search, [...unfolded]]);
  const holds = resting && held.view === view;
  const lines = holds ? holdForkInboxLines(held.lines, inbox.open) : fresh;
  if (!holds && (held.view !== view || !sameLines(held.lines, fresh)))
    setHeld({ view, lines: fresh });

  const groupLabel = (key: string) => {
    if (key === "other") return gt({ context: "group of single items" })`Other`;
    if (grouping === "kind") return kinds(key).many;
    if (grouping === "bot") return bots.name(key);
    return key === "today" ? gt`Today` : key === "week" ? gt`This week` : gt`Whenever`;
  };
  const groupings = [
    ["priority", gt`Priority`],
    ["kind", gt`Kind`],
    ["bot", gt`Bot`],
  ] as const;
  const [first, ...more] = props.updates;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 px-3 pt-3 pb-2">
        <Button
          size="xs"
          variant={props.quickOnly ? "ghost-muted" : "secondary"}
          aria-pressed={!props.quickOnly}
          onClick={() => props.onQuickOnly(false)}
        >
          {gt({ context: "every inbox item" })`All`}
          <span className="tabular-nums text-muted-foreground">{inbox.open.length}</span>
        </Button>
        {(quick.length > 0 || props.quickOnly) && (
          <Button
            size="xs"
            variant={props.quickOnly ? "secondary" : "ghost-muted"}
            aria-pressed={props.quickOnly}
            onClick={() => props.onQuickOnly(true)}
          >
            <InboxQuick />
            {gt`Quick`}
            <span className="tabular-nums text-muted-foreground">{quick.length}</span>
          </Button>
        )}
        <span className="flex-1" />
        <Menu>
          <MenuTrigger
            render={<Button size="xs" variant="ghost-muted" aria-label={gt`Group by`} />}
          >
            <LayersIcon />
            {groupings.find(([id]) => id === grouping)![1]}
            <ChevronDownIcon className="size-3 opacity-70" />
          </MenuTrigger>
          <MenuPopup align="end">
            {groupings.map(([id, label]) => (
              <MenuItem key={id} onClick={() => props.onGrouping(id)}>
                {label}
                {id === grouping && <CheckIcon className="ms-auto" />}
              </MenuItem>
            ))}
          </MenuPopup>
        </Menu>
      </div>
      {first && search === "" && !props.quickOnly && (
        <div className="shrink-0 border-b px-2 pb-1.5" onKeyDown={walkInboxLines}>
          <InboxLine
            icon={<MessageSquareIcon className="size-4" />}
            title={first.text}
            bot={bots.name(forkInboxBotKey(first))}
            selected={props.updatesOpen && more.length === 0}
            onClick={() => props.onUpdates(first)}
          />
          {more.length > 0 && (
            <button
              type="button"
              data-inbox-line
              aria-current={props.updatesOpen || undefined}
              onClick={() => props.onUpdates(null)}
              className={cn(
                LINE,
                FOCUS,
                "h-8 items-center text-sm",
                props.updatesOpen ? "bg-accent" : "hover:bg-accent/50",
              )}
            >
              <MessageSquareIcon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{gt`More updates`}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{more.length}</span>
              <ChevronRightIcon className="size-3 text-muted-foreground" />
            </button>
          )}
        </div>
      )}
      <div
        data-testid="inbox-list"
        className="min-h-0 flex-1 px-2"
        onPointerEnter={(event) => event.pointerType === "mouse" && setResting(true)}
        onPointerLeave={() => setResting(false)}
        onKeyDown={walkInboxLines}
      >
        <LegendList<Line>
          data={lines}
          keyExtractor={(line) => line.id}
          extraData={props.selected}
          estimatedItemSize={48}
          getItemType={(line) => line.type}
          drawDistance={320}
          className="h-full"
          contentContainerStyle={LIST_PADDING}
          renderItem={({ item: line }) =>
            line.type === "group" ? (
              <InboxHeading
                label={groupLabel(line.key)}
                count={line.count}
                icon={
                  line.key === "other" || grouping === "priority" ? null : grouping === "kind" ? (
                    <InboxKindIcon category={line.key} className="size-3.5" />
                  ) : (
                    <ForkBotIcon bot={bots.of(line.key)} className="size-3.5" />
                  )
                }
              />
            ) : line.type === "fold" ? (
              <button
                type="button"
                data-inbox-line
                aria-expanded={line.open}
                className={cn(
                  LINE,
                  FOCUS,
                  "h-7 items-center text-xs text-muted-foreground hover:bg-accent/50",
                )}
                onClick={() =>
                  setUnfolded((open) => {
                    const next = new Set(open);
                    if (!next.delete(line.id)) next.add(line.id);
                    return next;
                  })
                }
              >
                <span className="w-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate">
                  {line.open
                    ? gt`Show fewer from ${{ bot: bots.name(line.bot) }}`
                    : gt`${{ count: line.count }} more from ${{ bot: bots.name(line.bot) }}`}
                </span>
                <ChevronDownIcon className={cn("size-3", line.open && "rotate-180")} />
              </button>
            ) : (
              <InboxEntryLine
                entry={line.entry}
                bots={bots}
                nowMs={nowMs}
                selected={line.id === props.selected}
                closed={line.closed}
                onSelect={props.onSelect}
                onContextMenu={(target, event) => void openEntryMenu(target, event)}
              />
            )
          }
        />
      </div>
      {props.notice}
      {(inbox.snoozed.length > 0 || inbox.waiting.length > 0) && (
        <div className="shrink-0 border-t px-2 py-1.5">
          <PutAside
            label={gt({ context: "sidebar section" })`Snoozed`}
            entries={inbox.snoozed}
            action={gt({ context: "verb, end a snooze now" })`Wake`}
            onAction={props.onWake}
            onContextMenu={(target, event) => void openEntryMenu(target, event)}
            {...{ bots, nowMs, selected: props.selected, onSelect: props.onSelect }}
          />
          <PutAside
            label={gt`Waiting on others`}
            entries={inbox.waiting}
            action={gt`Take back`}
            onAction={props.onTakeBack}
            onContextMenu={(target, event) => void openEntryMenu(target, event)}
            {...{ bots, nowMs, selected: props.selected, onSelect: props.onSelect }}
          />
        </div>
      )}
    </div>
  );
}

const sameLines = (left: readonly Line[], right: readonly Line[]) =>
  left.length === right.length &&
  left.every((line, index) => {
    const other = right[index]!;
    return (
      line.id === other.id &&
      line.type === other.type &&
      (line.type !== "entry" || line.entry === (other as typeof line).entry) &&
      (line.type === "entry" || line.count === (other as typeof line).count)
    );
  });

/** What is out of the list for now: a count that opens. */
function PutAside(props: {
  label: string;
  entries: readonly ForkInboxEntry[];
  action: string;
  onAction: (entry: ForkInboxEntry) => void;
  onContextMenu?:
    | ((entry: ForkInboxEntry, event: MouseEvent<HTMLButtonElement>) => void)
    | undefined;
  bots: Bots;
  nowMs: number;
  selected: string | null;
  onSelect: (entry: ForkInboxEntry) => void;
}) {
  const [open, setOpen] = useState(false);
  if (props.entries.length === 0) return null;
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={cn(
          FOCUS,
          "flex h-7 w-full items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-muted-foreground hover:bg-accent/50",
        )}
      >
        <ChevronRightIcon className={cn("size-3", open && "rotate-90")} />
        <span className="flex-1 text-start">{props.label}</span>
        <span className="tabular-nums">{props.entries.length}</span>
      </button>
      {open && (
        <div className="max-h-52 overflow-y-auto" onKeyDown={walkInboxLines}>
          {props.entries.map((entry) => (
            <div key={forkInboxEntryId(entry)} className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <InboxEntryLine
                  entry={entry}
                  bots={props.bots}
                  nowMs={props.nowMs}
                  selected={forkInboxEntryId(entry) === props.selected}
                  onSelect={props.onSelect}
                  onContextMenu={props.onContextMenu}
                />
              </div>
              <Button size="xs" variant="ghost-muted" onClick={() => props.onAction(entry)}>
                {props.action}
              </Button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
