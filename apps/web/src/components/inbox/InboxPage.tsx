import { useAtomSet, useAtomValue } from "@effect/atom-react";
import {
  type ForkInboxLess,
  forkInboxNeighbors,
  forkInboxUpdateId,
  forkInboxUpdatesPage,
} from "@t3tools/client-runtime/state/fork-inbox-atoms";
import {
  type ForkInboxEntry,
  forkInboxEntryId,
  type ForkInboxHistoryEntry,
  followForkInboxEntry,
  forkInboxTalkId,
  groupForkInbox,
  type ForkInboxUpdateEntry,
  forkInboxVersionId,
} from "@t3tools/client-runtime/state/fork-inbox-list";
import type { EnvironmentId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import {
  CheckIcon,
  HistoryIcon,
  InboxIcon,
  SearchIcon,
  ServerOffIcon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";

import { environmentCatalog } from "../../connection/catalog";
import { isElectron } from "../../env";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { useClientSettings } from "../../hooks/useSettings";
import { isEditableFocused } from "../../lib/editableFocus";
import { isMacPlatform } from "../../lib/utils";
import {
  inboxThreadRef,
  useForkInbox,
  useForkInboxHistory,
  useForkInboxItem,
  useInboxBots,
} from "../../state/forkInbox";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useAtomCommand } from "../../state/use-atom-command";
import { formatDayAwareTimestamp } from "../../timestampFormat";
import { InboxFilePane, useInboxFilePanel } from "./InboxFilePane";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SidebarInset } from "../ui/sidebar";
import { Spinner } from "../ui/spinner";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { WorkspacePageHeader } from "../WorkspacePageHeader";
import { ClosedDraft, ClosedItem, InboxItem, SettledDraft } from "./InboxItem";
import { InboxHistoryList } from "./InboxHistoryList";
import { filterInbox, InboxList } from "./InboxList";
import { inboxSession, inboxStayingAtom } from "./inboxSession";
import { InboxUpdates } from "./InboxUpdates";
import { useInboxActions } from "./useInboxActions";
import { useInboxEntryMenu } from "./useInboxEntryMenu";

const groupingSchema = Schema.Literals(["priority", "kind", "bot"]);
type Selection =
  | { readonly type: "entry"; readonly entry: ForkInboxEntry }
  /** Null shows every update but the one already in the list. */
  | {
      readonly type: "updates";
      readonly only: string | null;
      readonly less: ForkInboxLess | null;
    };

/** ⌘Z takes back the last answer, and leaving the page sends the ones still waiting. */
function useInboxUndoKeys() {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window listeners for undo and page exit, tied to the shared submission buffer while mounted
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const modifier = isMacPlatform(navigator.platform) ? event.metaKey : event.ctrlKey;
      if (!modifier || event.shiftKey || event.altKey || event.key.toLowerCase() !== "z") return;
      if (event.defaultPrevented || event.repeat || isEditableFocused(event.target)) return;
      if (inboxSession.undoLatest()) event.preventDefault();
    };
    const flush = () => inboxSession.flush();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("pagehide", flush);
      flush();
      appAtomRegistry.set(inboxStayingAtom, null);
    };
  }, []);
}

function UndoStatus() {
  const gt = useGT();
  const latest = useAtomValue(inboxSession.stateAtom, (state) => state.pending.at(-1));
  // An update marked less offers its own Undo, in its row.
  if (!latest || latest.kind === "less") return null;
  const text = {
    answer: gt`Answered`,
    dismiss: gt`Dismissed`,
    send: gt`Sending`,
    reply: gt`Reply sent`,
    thread: gt`Thread started`,
    more: gt`More like this`,
  }[latest.kind];
  return (
    <div role="status" className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
      <span dir="auto" className="min-w-0 truncate max-md:sr-only">
        {text} · {latest.label}
      </span>
      <Button
        size="xs"
        variant="outline"
        title={isMacPlatform(navigator.platform) ? "⌘Z" : "Ctrl+Z"}
        onClick={() => inboxSession.undoLatest()}
      >
        <Undo2Icon />
        {gt`Undo`}
      </Button>
    </div>
  );
}

function RetryMachine({ environmentId }: { environmentId: EnvironmentId }) {
  const gt = useGT();
  const retryNow = useAtomCommand(environmentCatalog.retryNow);
  return (
    <Button size="sm" onClick={() => void retryNow(environmentId)}>
      {gt`Try again`}
    </Button>
  );
}

/** Fork: one list of everything bots need the user for. */
export function InboxPage({ initial }: { initial?: string | undefined }) {
  const gt = useGT();
  const inbox = useForkInbox();
  const setStaying = useAtomSet(inboxStayingAtom);
  const bots = useInboxBots();
  const actions = useInboxActions();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const narrow = useMediaQuery("(max-width: 899px)");
  const [view, setView] = useState<"queue" | "history">("queue");
  const [grouping, setGrouping] = useLocalStorage(
    "t3code:inbox:grouping",
    "priority",
    groupingSchema,
  );
  const [quickOnly, setQuickOnly] = useState(false);
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [past, setPast] = useState<ForkInboxHistoryEntry | null>(null);
  const [opened, setOpened] = useState(initial);
  const returned = useAtomValue(inboxSession.stateAtom, (state) => state.returned);
  const [seenReturn, setSeenReturn] = useState(returned);
  useInboxUndoKeys();

  const all = [...inbox.open, ...inbox.bots, ...inbox.snoozed, ...inbox.waiting];
  const count = inbox.open.length;
  const show = (entry: ForkInboxEntry | undefined) => {
    setSelection(entry ? { type: "entry", entry } : null);
    // An item its bot still has leaves the list once the user moves on.
    setStaying((item) => (item && entry && forkInboxTalkId(entry) === item ? item : null));
  };

  // A link from a thread names the entry to open, which may still be loading.
  const linked = opened === undefined ? undefined : all.find((e) => forkInboxEntryId(e) === opened);
  if (linked) {
    setOpened(undefined);
    show(linked);
  }
  // What was undone is on screen again.
  if (returned !== seenReturn) {
    setSeenReturn(returned);
    const entry = returned && all.find((candidate) => forkInboxVersionId(candidate) === returned);
    if (entry) show(entry);
  }
  // The most urgent one is open to begin with, where there is room beside the list.
  if (!selection && !narrow && opened === undefined && inbox.open[0]) show(inbox.open[0]);

  const chosen = selection?.type === "entry" ? selection.entry : null;
  const followed = chosen && followForkInboxEntry(all, forkInboxEntryId(chosen), chosen);
  const entry = followed?.entry ?? null;
  if (followed?.remember && followed.remember !== chosen)
    setSelection({ type: "entry", entry: followed.remember });
  const detail = useForkInboxItem(view === "queue" ? entry : null);
  const shownItem = detail.data?.item;
  const settled =
    entry &&
    (shownItem?.type === "user_input_request" || shownItem?.type === "comma_draft") &&
    shownItem.forkSettledAs !== undefined
      ? entry
      : null;
  const pastDetail = useForkInboxItem(view === "history" ? past : null);

  const afterClosing = (closed: ForkInboxEntry) => {
    if (narrow) show(undefined);
    else {
      const shown = filterInbox(inbox.open, bots, { quickOnly, search: search.trim() });
      const order = groupForkInbox(shown, grouping, inbox.nowMs).flatMap(({ entries }) => entries);
      const { previous, next } = forkInboxNeighbors(order, closed);
      show(next ?? previous);
    }
  };
  const closeIfSelected = (closed: ForkInboxEntry) => {
    if (
      selection?.type === "entry" &&
      entry &&
      forkInboxEntryId(closed) === forkInboxEntryId(entry)
    ) {
      afterClosing(closed);
    }
  };
  const entryMenu = useInboxEntryMenu({ bots, actions, onClosed: closeIfSelected });
  const updates =
    selection?.type === "updates"
      ? forkInboxUpdatesPage(inbox.updates, selection.only, selection.less)
      : null;
  if (updates?.rows.length === 0) show(narrow ? undefined : inbox.open[0]);

  const paneThread = view === "history" ? past : entry;
  const panelThread = useInboxFilePanel(paneThread ? [inboxThreadRef(paneThread)] : []);

  const { pending, unreached } = inbox.reach;
  const empty =
    all.length === 0 && inbox.updates.length === 0 && selection === null && view === "queue";
  const onBack = narrow ? () => show(undefined) : undefined;
  const unreachedNames = unreached.map(({ label }) => label).join(", ");
  const notice: ReactNode = (inbox.more > 0 || unreached.length > 0) && (
    <div className="flex shrink-0 flex-col gap-1 border-t px-4 py-2 text-xs text-muted-foreground">
      {inbox.more > 0 && <span>{gt`${{ count: inbox.more }} more are not shown.`}</span>}
      {unreached.length > 0 && (
        <span className="flex items-center gap-2">
          <ServerOffIcon aria-hidden className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {gt`Could not reach ${{ machines: unreachedNames }}`}
          </span>
        </span>
      )}
    </div>
  );

  let pane: ReactNode = null;
  if (view === "history") {
    const item = pastDetail.data?.item;
    if (past && item?.type === "user_input_request")
      pane = (
        <ClosedItem
          entry={past}
          item={item}
          bots={bots}
          actions={actions}
          nowMs={inbox.nowMs}
          onBack={narrow ? () => setPast(null) : undefined}
        />
      );
    else if (past && item?.type === "comma_draft" && item.forkSettledAs)
      pane = (
        <SettledDraft
          entry={past}
          item={item}
          bots={bots}
          actions={actions}
          onBack={narrow ? () => setPast(null) : undefined}
        />
      );
    else if (past && item?.type === "comma_draft")
      pane = (
        <ClosedDraft
          entry={past}
          item={item}
          bots={bots}
          actions={actions}
          onBack={narrow ? () => setPast(null) : undefined}
        />
      );
  } else if (updates)
    pane = (
      <InboxUpdates
        page={updates}
        onLess={(change) =>
          setSelection((current) =>
            current?.type === "updates" ? { ...current, less: change(current.less) } : current,
          )
        }
        bots={bots}
        actions={actions}
        onBack={onBack}
      />
    );
  else if (entry)
    pane = (
      <InboxItem
        key={forkInboxTalkId(entry)}
        entry={entry}
        detail={detail.data}
        bots={bots}
        nowMs={inbox.nowMs}
        actions={actions}
        onBack={onBack}
        onClosed={afterClosing}
        onSaid={(item) => setStaying(forkInboxTalkId(item))}
        notice={
          followed?.replaced && (
            <p role="status" className="text-sm text-muted-foreground">
              {gt`${{ bot: bots.name(`${entry.environmentId}\n${entry.botId}`) }} changed this while it was open. This is the current version.`}
            </p>
          )
        }
      />
    );

  const state =
    pending && !unreached.length ? (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Spinner size="xs" />
        {gt`Loading inbox…`}
      </p>
    ) : unreached.length > 0 ? (
      <>
        <h2 className="text-xl font-medium tracking-tight">{gt`Could not be reached`}</h2>
        <ul className="w-full max-w-104 divide-y rounded-2xl border bg-card shadow-xs">
          {unreached.map(({ environmentId, label, reachedAt }) => (
            <li key={environmentId} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <ServerOffIcon aria-hidden className="size-4 shrink-0" />
              <span className="flex min-w-0 flex-1 items-baseline gap-2">
                <span className="truncate font-medium">{label}</span>
                {reachedAt !== undefined && (
                  <span className="shrink-0 text-xs text-muted-foreground">
                    {gt`Last reached ${{
                      time: formatDayAwareTimestamp(
                        new Date(reachedAt).toISOString(),
                        timestampFormat,
                      ),
                    }}`}
                  </span>
                )}
              </span>
              <RetryMachine environmentId={environmentId} />
            </li>
          ))}
        </ul>
      </>
    ) : (
      <>
        <CheckIcon aria-hidden className="size-6 text-success-foreground" />
        <h2 className="text-xl font-medium tracking-tight">{gt`Inbox cleared`}</h2>
      </>
    );
  const standing = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center gap-5 p-6">
      {state}
    </div>
  );
  // Nothing open is left, and nothing is open to read.
  if (view === "queue" && pane === null && !narrow && count === 0 && inbox.updates.length === 0)
    pane = standing;

  const listShown = !narrow || pane === null;
  return (
    <SidebarInset className="relative h-dvh min-h-0 flex-row overflow-hidden overscroll-y-none">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
        <WorkspacePageHeader electron={isElectron} className="border-b">
          <InboxIcon aria-hidden className="size-4 shrink-0 max-sm:hidden" />
          <h1 className="text-sm font-medium">{gt`Inbox`}</h1>
          {count > 0 && (
            <Badge size="sm" variant="input">
              {count}
            </Badge>
          )}
          <ToggleGroup
            aria-label={gt`Inbox view`}
            variant="default"
            size="segmented"
            value={[view]}
            onValueChange={([next]) => {
              if (next === "queue" || next === "history") setView(next);
            }}
          >
            <ToggleGroupItem value="queue" variant="segmented">
              <InboxIcon />
              {gt({ context: "open inbox items" })`Queue`}
            </ToggleGroupItem>
            <ToggleGroupItem value="history" variant="segmented">
              <HistoryIcon />
              {gt`History`}
            </ToggleGroupItem>
          </ToggleGroup>
          <div className="flex min-w-0 flex-1 items-center justify-end gap-2 [-webkit-app-region:no-drag]">
            <UndoStatus />
            {searching ? (
              <div className="flex w-56 min-w-0 items-center gap-1">
                <Input
                  autoFocus
                  size="sm"
                  type="search"
                  aria-label={gt`Search the Inbox`}
                  placeholder={gt`Search the Inbox`}
                  value={search}
                  onChange={(event) => setSearch(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key !== "Escape") return;
                    setSearch("");
                    setSearching(false);
                  }}
                />
                <Button
                  size="icon-sm"
                  variant="ghost-muted"
                  aria-label={gt`Close search`}
                  onClick={() => {
                    setSearch("");
                    setSearching(false);
                  }}
                >
                  <XIcon />
                </Button>
              </div>
            ) : (
              <Button
                size="icon-sm"
                variant="ghost-muted"
                aria-label={gt`Search the Inbox`}
                onClick={() => setSearching(true)}
              >
                <SearchIcon />
              </Button>
            )}
          </div>
        </WorkspacePageHeader>
        {empty ? (
          standing
        ) : (
          <div className="flex min-h-0 flex-1">
            {listShown && (
              <aside
                className={
                  narrow
                    ? "flex min-h-0 min-w-0 flex-1 flex-col"
                    : "flex min-h-0 w-86 shrink-0 flex-col border-e"
                }
              >
                {view === "history" ? (
                  <InboxPast
                    selected={past && forkInboxEntryId(past)}
                    onSelect={setPast}
                    onContextMenu={entryMenu.openThreadMenu}
                    {...{ bots, search, nowMs: inbox.nowMs }}
                  />
                ) : (
                  <InboxList
                    inbox={inbox}
                    bots={bots}
                    search={search.trim()}
                    quickOnly={quickOnly}
                    onQuickOnly={setQuickOnly}
                    grouping={grouping}
                    onGrouping={setGrouping}
                    settled={settled}
                    selected={selection?.type === "entry" && entry ? forkInboxEntryId(entry) : null}
                    onSelect={show}
                    updates={inbox.updates}
                    updatesOpen={selection?.type === "updates"}
                    onUpdates={(update: ForkInboxUpdateEntry | null) => {
                      setStaying(null);
                      setSelection({
                        type: "updates",
                        only: update && forkInboxUpdateId(update),
                        less: null,
                      });
                    }}
                    onWake={(sleeping) => void actions.wake(sleeping)}
                    onTakeBack={(taken) => void actions.takeBack(taken)}
                    onEntryContextMenu={entryMenu.openEntryMenu}
                    onUpdateContextMenu={entryMenu.openThreadMenu}
                    notice={notice}
                  />
                )}
              </aside>
            )}
            {pane}
          </div>
        )}
      </div>
      {panelThread && <InboxFilePane thread={panelThread} />}
    </SidebarInset>
  );
}

/** Mounted only while shown, so the history is read when someone looks at it. */
function InboxPast(props: Omit<Parameters<typeof InboxHistoryList>[0], "rows" | "pending">) {
  const { rows, pending } = useForkInboxHistory();
  return <InboxHistoryList {...props} search={props.search.trim()} rows={rows} pending={pending} />;
}
