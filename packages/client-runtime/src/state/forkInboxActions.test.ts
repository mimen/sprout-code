import { EnvironmentId, RuntimeRequestId, ThreadId, TurnItemId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { mSource } from "gt-i18n";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { EnvironmentRpcUnavailableError } from "../rpc/client.ts";
import {
  createForkInboxActions,
  type ForkInboxClient,
  type ForkInboxJob,
  replayForkInboxJob,
} from "./forkInboxActions.ts";
import {
  type ForkInboxBriefingEntry,
  forkInboxBriefingId,
  forkInboxBriefingReply,
  forkInboxBriefingSubject,
} from "./forkInboxBriefings.ts";
import type { ForkInboxEntry } from "./forkInboxList.ts";
import { createForkInboxPhone } from "./forkInboxPhone.ts";
import { createForkInboxSession, type ForkInboxSavedSubmission } from "./forkInboxSession.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const environmentId = EnvironmentId.make("mini");
const threadId = ThreadId.make("bot");
const entry: ForkInboxEntry = {
  environmentId,
  threadId,
  botId: "bot",
  key: "q",
  version: "1",
  type: "question",
  title: "Restart the Mac Mini",
  category: "decision",
  createdAt: "2027-01-01T12:00:00.000Z",
};

const lost = (outcomeUnknown?: true) =>
  AsyncResult.failure(
    Cause.fail(
      new EnvironmentRpcUnavailableError({
        environmentId,
        message: "Connection lost.",
        ...(outcomeUnknown ? { outcomeUnknown } : {}),
      }),
    ),
  );

function app(holds: boolean) {
  const sent: { readonly name: string; readonly input: unknown }[] = [];
  const results: Record<string, unknown[]> = {};
  const command = (name: string) => async (value: { readonly input: unknown }) => {
    sent.push({ name, input: value.input });
    return (results[name]?.shift() ?? AsyncResult.success({ outcome: "sent" })) as never;
  };
  let ids = 0;
  let disk: readonly ForkInboxSavedSubmission<ForkInboxJob>[] = [];
  const notify = vi.fn();
  const client: ForkInboxClient = {
    respond: command("respond"),
    dismiss: command("dismiss"),
    startTurn: command("startTurn"),
    actOnInbox: command("actOnInbox"),
    snoozeQuestion: command("snoozeQuestion"),
    snoozeItem: command("snoozeItem"),
    actOnDraft: command("actOnDraft"),
    answerSecret: command("answerSecret"),
    scheduleTask: command("scheduleTask"),
    readThread: () => ({ runtimeMode: "full-access", interactionMode: "default" }) as never,
    refresh: async () => {},
    readItem: async () => null,
    newId: () => `id-${++ids}`,
    messages: mSource,
    notify,
    holds,
  };
  const registry = AtomRegistry.make();
  const session = createForkInboxSession<ForkInboxJob>({
    registry,
    windowMs: 1_000,
    ...(holds
      ? {
          holding: {
            save: async (next: typeof disk) => {
              disk = next;
            },
            reachable: () => true,
            replay: (job: ForkInboxJob) =>
              replayForkInboxJob(client, job, { label: "", closes: [] }),
            stillOpen: () => true,
            retryMs: 1_000,
          },
        }
      : {}),
  });
  return {
    actions: createForkInboxActions(client, session),
    state: () => registry.get(session.stateAtom),
    sent,
    results,
    notify,
    disk: () => disk,
  };
}

it("repeats a lost answer and a lost message under the ids they were made with", async () => {
  const { actions, sent, results, disk, notify } = app(true);
  results.respond = [lost(true)];
  results.startTurn = [lost(true)];
  actions.answer(entry, RuntimeRequestId.make("q"), { answers: { q: "Yes" } });
  actions.reply({ ...entry, key: "d" }, { text: "Which Erin?", attachments: [] });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(disk()).toHaveLength(2);
  // Stored as data, so the next start of the app can send the very same commands.
  expect(JSON.parse(JSON.stringify(disk()))).toEqual(disk());
  await vi.advanceTimersByTimeAsync(1_000);
  for (const name of ["respond", "startTurn"]) {
    const [first, second, ...more] = sent.filter((command) => command.name === name);
    expect(second!.input).toEqual(first!.input);
    expect(first!.input).toMatchObject({ commandId: expect.any(String) });
    expect(more).toEqual([]);
  }
  expect(disk()).toEqual([]);
  expect(notify).not.toHaveBeenCalled();
});

it("takes a report off the list when it is done, not when it is replied to", async () => {
  const { actions, sent, results, state } = app(false);
  const report: ForkInboxBriefingEntry = {
    environmentId,
    threadId,
    botId: "models",
    id: "dec-23",
    report: "AI plan usage",
    takeaway: "Google AI Ultra has slack.",
    attachmentId: "page-html",
    height: 900,
    at: "2026-12-23T12:00:00.000Z",
  };
  const isClosed = () => state().closed.has(forkInboxBriefingId(report));
  actions.reply(forkInboxBriefingSubject(report), {
    text: forkInboxBriefingReply(report, "Drop it"),
    attachments: [],
  });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(isClosed()).toBe(false);
  expect(sent).toMatchObject([
    { input: { message: { text: "[Inbox reply · AI plan usage, Dec 23, 2026]\nDrop it" } } },
  ]);

  actions.finishBriefing(report);
  expect(isClosed()).toBe(true);
  results.actOnInbox = [lost()];
  await vi.advanceTimersByTimeAsync(1_000);
  expect(sent.at(-1)).toMatchObject({
    name: "actOnInbox",
    input: { threadId, change: { type: "acknowledge", updateIds: ["dec-23"] } },
  });
  expect(isClosed()).toBe(false);
  expect(state().errors.get(forkInboxBriefingId(report))).toBe("Connection lost.");
});

it("returns what the server refused, with the reason", async () => {
  const { actions, results, state, notify } = app(true);
  results.actOnDraft = [AsyncResult.success({ outcome: "changed" })];
  const draft = {
    type: "comma_draft",
    id: TurnItemId.make("d"),
    threadId,
    draftId: "c1",
    draftUpdatedAt: 1,
    recipientName: "Erin",
  } as never;
  actions.sendDraft(entry, draft, { type: "send", text: "hey", seenMovedAt: null });
  await vi.advanceTimersByTimeAsync(1_000);
  expect(state().closed.size).toBe(0);
  expect([...state().errors.values()]).toEqual([
    "The draft to Erin was edited in Comma. Check the new text and submit again.",
  ]);
  expect(notify).toHaveBeenCalledOnce();
});

it("hands a question or a draft to the thread started on it, and leaves a secret in the list", async () => {
  const { actions, sent } = app(false);
  const started = (item: object) => actions.startThread(entry, item as never, "Read up on this.");
  expect(await started({ type: "user_input_request", requestId: "q" })).toBe(true);
  expect(await started({ type: "comma_draft", id: "comma-draft:d" })).toBe(true);
  expect(await started({ type: "secret_request", id: "s" })).toBe(true);
  expect(sent.flatMap(({ name, input }) => (name === "actOnInbox" ? [input] : []))).toMatchObject([
    { change: { type: "hand_off", requestId: "q" } },
    { change: { type: "hand_off", requestId: "comma-draft:d" } },
  ]);
});

it("without a store, brings back what found no connection, as the web app does", async () => {
  const { actions, sent, results, state, notify } = app(false);
  results.respond = [lost()];
  actions.answer(entry, RuntimeRequestId.make("q"), async () => ({ answers: { q: "Yes" } }));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent).toHaveLength(1);
  expect([...state().errors.values()]).toEqual(["Connection lost."]);
  expect(notify).toHaveBeenCalledOnce();
});

it("a phone closed on an answer sends it once at the next start, when its machine is back", async () => {
  const sent: unknown[] = [];
  let disk: string | null = null;
  const start = (connectionState: "connected" | "offline") => {
    const registry = AtomRegistry.make();
    const machines = Atom.make([{ environmentId, connectionState }] as never[]);
    const phone = createForkInboxPhone({
      registry,
      machinesAtom: machines,
      list: {
        inboxAtom: Atom.make({
          entries: [entry],
          updates: [],
          briefings: [],
          more: 0,
          reach: { pending: false, unreached: [] },
        }),
        refresh: async () => {},
      } as never,
      commands: {
        newId: () => "answer-1",
        messages: mSource,
        readThread: () => null,
        respond: async (value: { readonly input: unknown }) => {
          sent.push(value.input);
          return AsyncResult.success({ sequence: 1 });
        },
      } as never,
      read: async () => disk,
      write: async (saved) => void (disk = saved),
    });
    let tell = (_state: string) => {};
    phone.install((listener) => {
      tell = listener;
      return () => {};
    });
    return { registry, machines, phone, tell: (state: string) => tell(state) };
  };
  const before = start("offline");
  const requestId = RuntimeRequestId.make("q");
  before.phone.actions.answer(entry, requestId, { answers: { q: "Yes" } });
  expect(before.registry.get(before.phone.countAtom)).toBe(0);
  before.tell("background");
  await vi.advanceTimersByTimeAsync(0);
  expect(sent).toEqual([]);

  const after = start("offline");
  await vi.advanceTimersByTimeAsync(0);
  expect(after.registry.get(after.phone.countAtom)).toBe(0);
  after.registry.set(after.machines, [{ environmentId, connectionState: "connected" }] as never[]);
  after.tell("active");
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent).toMatchObject([{ commandId: "answer-1", requestId: "q", answers: { q: "Yes" } }]);
});
