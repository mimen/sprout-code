import { EnvironmentId, type ForkBot } from "@t3tools/contracts";
import { Atom, AsyncResult } from "effect/reactivity";
import type { createForkInboxAtoms } from "./forkBots.ts";
import type { EnvironmentThreadShell } from "./models.ts";
import type { ThreadPendingUserInput } from "./threadRequests.ts";

export function forkInboxSelection(
  requests: readonly ThreadPendingUserInput[],
  selected: string | null,
) {
  // Provider forms share a question cursor and one submission for the whole bundle.
  const forms = requests.filter(
    (request) => request.responseMode !== "message" || request.questions.length !== 1,
  );
  if (forms.length) return { choices: [], active: forms };
  return {
    choices: requests,
    active: requests.filter((request) => request.requestId === selected),
  };
}

export function forkInboxLabel(request: ThreadPendingUserInput) {
  const q = request.questions[0];
  const header = q?.header.trim();
  return header && !/^question(\s+\d+)?$/i.test(header) ? header : q?.question;
}

import type { RuntimeRequestId, ScopedThreadRef, ProviderInstanceId } from "@t3tools/contracts";

export interface ForkSignInTarget {
  readonly threadRef: ScopedThreadRef;
  readonly requestId: RuntimeRequestId;
  readonly questionId: string;
  readonly instanceId: ProviderInstanceId;
}

export function forkSignInInput(target?: ForkSignInTarget) {
  return target
    ? {
        forkInbox: {
          threadId: target.threadRef.threadId,
          requestId: target.requestId,
          questionId: target.questionId,
        },
      }
    : {};
}

export type QuestionCursor = {
  readonly id: ThreadPendingUserInput["requestId"] | null;
  readonly index: number;
  readonly reviewing: boolean;
};

// Keep the same question through inserts and removals. If it closes, take the next
// question in its old slot, wrapping to the start when the last one closes.
export function resolveQuestionCursor(
  choices: readonly Pick<ThreadPendingUserInput, "requestId">[],
  cursor: QuestionCursor,
): QuestionCursor {
  const current = choices.findIndex((q) => q.requestId === cursor.id);
  const index = current >= 0 ? current : cursor.index < choices.length ? cursor.index : 0;
  const id = choices[index]?.requestId ?? null;
  const reviewing = cursor.reviewing && id !== null;
  return id === cursor.id && index === cursor.index && reviewing === cursor.reviewing
    ? cursor
    : { id, index, reviewing };
}

export type ForkInboxType = "all" | "questions" | "tasks" | "messages" | "emails" | "auth";

type Reported = { readonly kind: string; readonly manualAuth?: boolean | undefined };
type Asked = {
  readonly questions: readonly {
    readonly forkSignInInstanceId?: string | undefined;
    readonly forkTask?: boolean | undefined;
    readonly forkManualAuth?: boolean | undefined;
  }[];
};

export function forkInboxKind(request: Reported | Asked) {
  if (!("questions" in request)) {
    if (request.kind !== "do") return "question";
    return request.manualAuth ? "auth" : "task";
  }
  if (request.questions.some((q) => q.forkSignInInstanceId || (q.forkTask && q.forkManualAuth)))
    return "auth";
  return request.questions.some((q) => q.forkTask) ? "task" : "question";
}

export function forkInboxFilter(type: ForkInboxType = "all") {
  const matches = (kind: ForkInboxType) => type === "all" || type === kind;
  const matchesRequest = (request: Reported | Asked) => {
    const kind = forkInboxKind(request);
    return matches(kind === "auth" ? "auth" : kind === "task" ? "tasks" : "questions");
  };
  return {
    type,
    tasks: matches("tasks"),
    auth: matches("auth"),
    question: matchesRequest,
    task: matchesRequest,
    draft: (item: { readonly platform: string }) =>
      matches(item.platform === "gmail" ? "emails" : "messages"),
  };
}

// Subscribe to bot metadata only while the global reader is mounted.
export function forkInboxDirectory(
  source: Pick<ReturnType<typeof createForkInboxAtoms>, "inboxEnvironmentIdsAtom" | "list">,
) {
  return Atom.make((get) => {
    const bots = new Map<string, ForkBot>();
    for (const id of get(source.inboxEnvironmentIdsAtom).split(",").filter(Boolean)) {
      const result = get(source.list({ environmentId: EnvironmentId.make(id), input: {} }));
      for (const bot of AsyncResult.getOrElse(result, () => null)?.bots ?? [])
        bots.set(id + "\n" + bot.id, bot);
    }
    return bots;
  });
}

export function forkInboxDepartments<
  T extends Pick<EnvironmentThreadShell, "environmentId" | "botId">,
>(
  threads: readonly T[],
  bots: ReadonlyMap<string, Pick<ForkBot, "name" | "group">>,
  selection: string,
  chats: string,
) {
  const names = new Map<string, string>();
  const selected = threads.filter((thread) => {
    const id = thread.botId;
    const bot = id ? bots.get(thread.environmentId + "\n" + id) : undefined;
    const group = bot?.group?.trim();
    const value = group ? "group:" + group : id ? "bot:" + id : "chats";
    names.set(value, group || bot?.name || id || chats);
    return value === selection;
  });
  // Finishing the last item must not move the reader into a different department.
  if (selection !== "all" && !names.has(selection))
    names.set(
      selection,
      selection === "chats" ? chats : selection.slice(selection.indexOf(":") + 1),
    );
  const active = selection;
  return {
    active,
    threads: active === "all" ? threads : selected,
    options: Array.from(names, ([value, label]) => ({ value, label })).sort((a, b) =>
      a.label.localeCompare(b.label),
    ),
  };
}
