import { describe, expect, it } from "vite-plus/test";

import { initialWorkspaceTabsState, workspaceTabsReducer } from "./workspace-tabs-state";
import { forkBotsTabThreads } from "./forkBotsTabState";

describe("fork bots tab", () => {
  const bot = { botId: "cos" };
  const owned = { botId: null, ownerBotThreadId: "bot-thread" };
  const plain = { botId: null };
  const threads = [bot, owned, plain];

  it("splits bot threads from Chats, listing threads a bot owns in both", () => {
    expect(forkBotsTabThreads(threads, "bots")).toEqual([bot, owned]);
    expect(forkBotsTabThreads(threads, "chats")).toEqual([owned, plain]);
    expect(forkBotsTabThreads(threads, "all")).toBe(threads);
  });

  it("shares one search between Chats and Bots", () => {
    const state = workspaceTabsReducer(
      workspaceTabsReducer(initialWorkspaceTabsState("bots"), { type: "search" }),
      { type: "query", query: "cfo" },
    );
    expect(state.tabs.threads.query).toBe("cfo");
    expect(state.tabs.bots).toBe(state.tabs.threads);
  });
});
