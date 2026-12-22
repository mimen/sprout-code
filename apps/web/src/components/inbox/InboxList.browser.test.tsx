import "~/index.css";

import type { ForkInboxEntry } from "@t3tools/client-runtime/state/fork-inbox-list";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { dismissContextMenu } from "../../contextMenuFallback";
import { InboxList } from "./InboxList";

const ENV_ID = EnvironmentId.make("environment-local");
const NOW_MS = Date.parse("2026-12-22T20:00:00.000Z");

const makeEntry = (key: string, overrides?: Partial<ForkInboxEntry>): ForkInboxEntry => ({
  environmentId: ENV_ID,
  key,
  threadId: ThreadId.make(`thread:${key}`),
  botId: "scheduler",
  type: "question",
  version: "1",
  title: `Question ${key}`,
  category: "decision",
  createdAt: "2026-12-22T19:00:00.000Z",
  ...overrides,
});

const bots = {
  of: () => undefined,
  name: () => "Scheduler",
} as never;

const openContextMenuGuard = (): Disposable => ({ [Symbol.dispose]: dismissContextMenu });

describe("InboxList right-click snooze", () => {
  it("opens Snooze presets on right-click and invokes onSnooze when a preset is chosen", async () => {
    using _menu = openContextMenuGuard();
    const openEntry = makeEntry("q1", { title: "Approve weekly calendar holds" });
    const onSnooze = vi.fn();
    const onOpenThread = vi.fn();

    await using screen = await render(
      <div className="flex h-120 w-86 flex-col">
        <InboxList
          inbox={{
            open: [openEntry],
            snoozed: [],
            waiting: [],
            updates: [],
            more: 0,
            nowMs: NOW_MS,
            reach: { pending: false, unreached: [] },
          }}
          bots={bots}
          search=""
          quickOnly={false}
          onQuickOnly={() => {}}
          grouping="priority"
          onGrouping={() => {}}
          selected={null}
          onSelect={() => {}}
          updates={[]}
          updatesOpen={false}
          onUpdates={() => {}}
          onSnooze={onSnooze}
          onWake={() => {}}
          onTakeBack={() => {}}
          onOpenThread={onOpenThread}
          canOperate={() => true}
          notice={null}
        />
      </div>,
    );

    const row = screen.getByRole("button", { name: /Approve weekly calendar holds/i });
    await userEvent.click(row, { button: "right" });

    const snoozeItem = page.getByRole("menuitem", { name: /^Snooze$/i });
    await expect.element(snoozeItem).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: /^Open thread$/i })).toBeVisible();

    await userEvent.hover(snoozeItem);
    const customItem = page.getByRole("menuitem", { name: /Custom/i });
    await expect.element(customItem).toBeVisible();

    const submenu = page.getByRole("menu", { name: /Snooze/i });
    const firstPreset = submenu.getByRole("menuitem").first();
    await userEvent.click(firstPreset);

    await expect.poll(() => onSnooze.mock.calls.length).toBe(1);
    expect(onSnooze.mock.calls[0]?.[0]).toBe(openEntry);
    expect(typeof onSnooze.mock.calls[0]?.[1]).toBe("string");
    expect(onOpenThread).not.toHaveBeenCalled();
  });

  it("offers Wake and Snooze on right-clicking a snoozed row", async () => {
    using _menu = openContextMenuGuard();
    const snoozedEntry = makeEntry("q2", {
      title: "Review holiday schedule",
      snoozedUntil: "2026-12-23T17:00:00.000Z",
    });
    const onWake = vi.fn();

    await using screen = await render(
      <div className="flex h-120 w-86 flex-col">
        <InboxList
          inbox={{
            open: [],
            snoozed: [snoozedEntry],
            waiting: [],
            updates: [],
            more: 0,
            nowMs: NOW_MS,
            reach: { pending: false, unreached: [] },
          }}
          bots={bots}
          search=""
          quickOnly={false}
          onQuickOnly={() => {}}
          grouping="priority"
          onGrouping={() => {}}
          selected={null}
          onSelect={() => {}}
          updates={[]}
          updatesOpen={false}
          onUpdates={() => {}}
          onSnooze={() => {}}
          onWake={onWake}
          onTakeBack={() => {}}
          onOpenThread={() => {}}
          canOperate={() => true}
          notice={null}
        />
      </div>,
    );

    await userEvent.click(screen.getByRole("button", { name: /Snoozed/i }));
    const row = page.getByRole("button", { name: /Review holiday schedule/i });
    await userEvent.click(row, { button: "right" });

    const wakeItem = page.getByRole("menuitem", { name: /^Wake/i });
    await expect.element(wakeItem).toBeVisible();
    await expect.element(page.getByRole("menuitem", { name: /^Snooze$/i })).toBeVisible();

    await userEvent.click(wakeItem);
    await expect.poll(() => onWake.mock.calls.length).toBe(1);
    expect(onWake).toHaveBeenCalledWith(snoozedEntry);
  });
});
