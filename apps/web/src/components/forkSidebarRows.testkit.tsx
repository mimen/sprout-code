import { createMemoryHistory } from "@tanstack/react-router";
import { ThreadId, TurnItemId } from "@t3tools/contracts/baseSchemas";
import { DEFAULT_CLIENT_SETTINGS, type ClientSettings } from "@t3tools/contracts/settings";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { AppRoot } from "~/AppRoot";
import "~/components/ChatView";
import "~/index.css";
import { openCommandPalette } from "~/commandPaletteBus";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  dispatchedCommands,
  installFakeEnvironment,
  threadWithHistory,
  type FakeThread,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

const failedTitle = "Broken build";
const draftBody = "Soundcheck is at 4";

const thread = (
  name: string,
  title: string,
  forkShell: NonNullable<FakeThread["forkShell"]> = {},
): FakeThread => ({ ...threadWithHistory(name, 1), title, forkShell: { title, ...forkShell } });

/** The real app on these threads, opened at the first one. */
async function openApp(
  threads: ReadonlyArray<FakeThread>,
  settings: Partial<ClientSettings> = {},
  options: Parameters<typeof installFakeEnvironment>[1] = {},
) {
  await page.viewport(1400, 900);
  const environment = installFakeEnvironment(threads, { acceptCommands: true, ...options });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    ...settings,
  });
  const router = getRouter(
    createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${threads[0]!.id}`] }),
  );
  await router.load();
  const app = await render(<AppRoot router={router} />, { router: false });
  return {
    async [Symbol.asyncDispose]() {
      await app[Symbol.asyncDispose]();
      environment[Symbol.dispose]();
    },
  };
}

const rowOf = (title: string) =>
  page
    .getByText(title, { exact: true })
    .first()
    .element()
    .closest<HTMLElement>("[data-thread-item], li")!;

it("keeps open bot chats in their own section", async () => {
  const bot = ThreadId.make("bot-labels");
  await using _app = await openApp([
    thread("plain", "Plan the trip"),
    thread("bot-labels", "Label manager", {
      botId: "label-manager",
      botChatAt: "2026-03-17T19:12:28.000Z",
    }),
    thread("owned", "Listen to demos", { ownerBotThreadId: bot }),
  ]);
  const heading = page.getByTestId("sidebar-bots-header");
  await expect.element(page.getByText("Plan the trip").first()).toBeVisible();
  await expect.element(heading, { timeout: 5_000 }).toBeVisible();
  await expect.element(page.getByText("Label manager").first()).toBeVisible();
  const order = [heading.element(), rowOf("Label manager")];
  expect(order[0]!.compareDocumentPosition(order[1]!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  // An ordinary thread stays in the ordinary list.
  expect(rowOf("Plan the trip")).not.toBe(rowOf("Label manager"));
});

it("offers a thread's bot entries in its row's menu and in its header's", async () => {
  await using _app = await openApp([thread("plain", "Plan the trip")]);
  const make = page.getByText("Make this thread a bot…");
  await expect.element(page.getByText("Plan the trip").first()).toBeVisible();
  for (const open of [
    () => userEvent.click(rowOf("Plan the trip"), { button: "right" }),
    () => userEvent.click(page.getByRole("button", { name: "Thread actions for Plan the trip" })),
  ]) {
    await open();
    await expect.element(page.getByText("Bots", { exact: true }).last()).toBeVisible();
    await expect.element(page.getByText("Copy link", { exact: true })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByText("Copy link", { exact: true })).not.toBeInTheDocument();
  }
  await expect.element(make).not.toBeInTheDocument();
});

it("shows a pin where the row layout puts it", async () => {
  await using _app = await openApp(
    [
      thread("pinned", "Pay the band", {
        pinnedAt: DateTime.makeUnsafe("2026-03-17T19:12:28.000Z"),
      }),
    ],
    { sidebarRowLayout: { top: ["pin", "projectName"], title: ["title"], bottom: [], hidden: [] } },
  );
  await expect.element(page.getByText("Pay the band").first()).toBeVisible();
  expect(
    rowOf("Pay the band").querySelector('[aria-label="Unpin thread"], [aria-label="Pinned"]'),
  ).not.toBeNull();
});

it("snoozes a row until a time typed in words", async () => {
  await using _app = await openApp([
    thread("current", "Open conversation"),
    thread("later", "Chase the invoice"),
  ]);
  await expect.element(page.getByText("Chase the invoice").first()).toBeVisible();
  await userEvent.hover(rowOf("Chase the invoice"));
  await userEvent.click(
    page.elementLocator(rowOf("Chase the invoice")).getByRole("button", { name: "Snooze thread" }),
  );
  await expect.element(page.getByRole("menuitem", { name: /Custom/ })).toBeVisible();
  const field = page.getByRole("textbox", { name: "Snooze until" });
  await expect.element(field, { timeout: 5_000 }).toBeVisible();
  await userEvent.fill(field, "in 3 days");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(
      dispatchedCommands().filter((command) => command.type === "thread.snooze"),
    ).toMatchObject([{ threadId: "later", snoozedUntil: expect.any(String) }]),
  );
});

it("goes to Today and to the Inbox from the command palette", async () => {
  // Both pages load on demand, and on a busy machine a first load can outlast the waits below.
  await Promise.all([
    import("~/components/today/TodayPage"),
    import("~/components/inbox/InboxPage"),
  ]);
  await using _app = await openApp([thread("current", "Open conversation")]);
  await expect.element(page.getByText("Open conversation").first()).toBeVisible();
  for (const [query, title, seen] of [
    ["briefing", "Today", page.getByRole("heading", { name: "Today", exact: true })],
    ["decisions", "Inbox", page.getByRole("heading", { name: "Inbox", exact: true })],
  ] as const) {
    openCommandPalette({ query });
    const choice = page.getByRole("option", { name: title, exact: true });
    await expect.element(choice, { timeout: 3_000 }).toBeVisible();
    await userEvent.click(choice);
    await expect.element(seen, { timeout: 3_000 }).toBeVisible();
  }
});

it("names no project on a thread that has none", async () => {
  await using _app = await openApp(
    [thread("scratch", "Quick question")],
    {},
    {
      extraProjects: [],
      scratchWorkspaceRoot: "/workspace/render",
    },
  );
  await expect.element(page.getByText("Quick question").first()).toBeVisible();
  expect(rowOf("Quick question").textContent).not.toContain("render");
});

it("can show a row's status as its icon alone, and still says it to a screen reader", async () => {
  const failed = threadWithHistory("failed", 1);
  await using _app = await openApp(
    [
      thread("current", "Open conversation"),
      {
        ...failed,
        title: failedTitle,
        runs: [{ ...failed.runs[0]!, status: "failed" }],
        forkShell: {
          title: failedTitle,
          status: "failed",
          lastVisitedAt: DateTime.makeUnsafe("2022-01-01T00:00:00.000Z"),
        },
      },
    ],
    { sidebarRowLayout: { top: ["time:compact"], title: ["title"], bottom: [], hidden: [] } },
  );
  await expect.element(page.getByText(failedTitle).first()).toBeVisible();
  const words = rowOf(failedTitle).querySelector("[data-status-text]");
  expect(words?.textContent).toBeTruthy();
  expect(words!.getBoundingClientRect().width).toBeLessThanOrEqual(1);
});

it("shows a message an agent drafted as a card that can be sent", async () => {
  const base = threadWithHistory("draft", 1);
  const [first] = base.items;
  await using _app = await openApp([
    {
      ...base,
      items: [
        ...base.items,
        {
          ...(first as object),
          id: TurnItemId.make("comma-draft:1"),
          ordinal: 2,
          type: "comma_draft",
          conversationId: "conversation",
          draftId: "draft",
          draftUpdatedAt: 1,
          platform: "imessage",
          recipientName: "Sam Rivera",
          recipientAddress: "",
          text: draftBody,
          attachments: [],
          url: "https://comma.test",
          draftStatus: "open",
        } as unknown as FakeThread["items"][number],
      ],
    },
  ]);
  await expect.element(page.getByText("Answer 0 for draft.")).toBeVisible();
  await expect.element(page.getByText("Sam Rivera").first(), { timeout: 5_000 }).toBeVisible();
  await expect.element(page.getByRole("button", { name: /^Send/ }).last()).toBeEnabled();
});
