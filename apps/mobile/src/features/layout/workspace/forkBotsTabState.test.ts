import { describe, expect, it } from "vite-plus/test";

import { initialWorkspaceTabsState, workspaceTabsReducer } from "./workspace-tabs-state";
import { forkBotsTabThreads } from "./forkBotsTabState";

describe("fork bots tab", () => {
  const quiet = { botChatAt: null, settledOverride: null };
  const bot = { botId: "cos", ...quiet };
  const chatting = { botId: "finance", ...quiet, botChatAt: "2026-12-22T10:00:00.000Z" };
  const owned = { botId: null, ...quiet, ownerBotThreadId: "bot-thread" };
  const plain = { botId: null, ...quiet };
  const threads = [bot, chatting, owned, plain];

  it("lists in both tabs the threads a bot owns and the bots the user is chatting with", () => {
    expect(forkBotsTabThreads(threads, "bots")).toEqual([bot, chatting, owned]);
    expect(forkBotsTabThreads(threads, "chats")).toEqual([chatting, owned, plain]);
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
