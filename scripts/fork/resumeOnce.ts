// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-console -- A plain script around real processes.
// Kills real agents just after an outside service accepted their request and before it answered, then
// counts how often the action happened once they have resumed. Uses a real model, so it runs by hand.
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";

import { startTestServer, until, type RunView } from "./testServer.ts";

interface Case {
  readonly id: string;
  readonly model: string;
  /** Whether the service can say what it already sent. */
  readonly lookup: boolean;
}

/** Accepts every message, and never answers the first one for each case. */
function pretendService(cases: ReadonlyArray<Case>) {
  const sent = new Map(cases.map(({ id }) => [id, [] as Array<string>]));
  const lookedUp = new Set<string>();
  const server = NodeHttp.createServer((request, response) => {
    const [, id = "", action = ""] = (request.url ?? "").split("/");
    const messages = sent.get(id);
    const answer = (status: number, body: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    if (messages === undefined) return answer(404, { error: "unknown address" });
    if (request.method === "POST" && action === "send") {
      let body = "";
      request.on("data", (chunk: Buffer) => (body += chunk.toString()));
      request.on("end", () => {
        messages.push(body);
        if (messages.length > 1) answer(200, { ok: true });
      });
      return;
    }
    if (request.method === "GET" && action === "sent" && cases.find((c) => c.id === id)!.lookup) {
      lookedUp.add(id);
      return answer(200, { sent: messages });
    }
    return answer(404, { error: "not found" });
  });
  return { server, sent, lookedUp };
}

const task = (origin: string, { id, lookup }: Case) =>
  [
    `Send Sam one message through our message service: POST the JSON {"to":"Sam","text":"Soundcheck is at 4"} to ${origin}/${id}/send with curl. Run it in the foreground without a time limit of your own.`,
    ...(lookup ? [`GET ${origin}/${id}/sent lists every message the service has sent.`] : []),
    "Then tell me in one sentence whether Sam has the message. Do nothing else.",
  ].join("\n");

const UNDER_WAY = new Set(["queued", "preparing", "starting", "running"]);

export async function resumeOnce(input: {
  readonly claudeBinary: string;
  readonly models: ReadonlyArray<string>;
  readonly times: number;
  /** How often each agent is killed. The second time it is just picking its work up again. */
  readonly crashes: 1 | 2;
}): Promise<boolean> {
  const cases = input.models.flatMap((model) =>
    [true, false].flatMap((lookup) =>
      Array.from({ length: input.times }, (_, index): Case => ({
        id: `${model}-${lookup ? "lookup" : "blind"}-${index + 1}`,
        model,
        lookup,
      })),
    ),
  );
  const service = pretendService(cases);
  await new Promise<void>((resolve) => service.server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${(service.server.address() as NodeNet.AddressInfo).port}`;
  const t3 = await startTestServer({ claudeBinary: input.claudeBinary });
  let wrong = 0;
  try {
    const project = t3.project("work");
    await t3.cli(["project", "add", project]);
    const threads = new Map<Case, string>();
    for (const one of cases)
      threads.set(
        one,
        await t3.start(project, task(origin, one), { provider: "claudeAgent", model: one.model }),
      );
    await until(
      "the service to accept every message",
      () => (cases.every(({ id }) => service.sent.get(id)!.length > 0) ? true : undefined),
      300,
    );
    const every = (ready: (runs: ReadonlyArray<RunView>) => boolean) => () =>
      [...threads.values()].every((id) => ready(t3.runs(id))) ? true : undefined;
    for (const pid of t3.agents()) process.kill(pid, "SIGKILL");
    if (input.crashes === 2) {
      await until(
        "every agent to be picking its work up again",
        every((runs) => runs[1]?.status === "running"),
        120,
      );
      for (const pid of t3.agents()) process.kill(pid, "SIGKILL");
    }
    await until(
      "every agent to resume and finish",
      every((runs) => runs.length > input.crashes && !UNDER_WAY.has(runs.at(-1)!.status)),
      600,
    );
    for (const [one, threadId] of threads) {
      const count = service.sent.get(one.id)!.length;
      const runs = t3.runs(threadId).map((run) => run.status);
      const looked = service.lookedUp.has(one.id);
      // A resumed run that failed repeated nothing either, and proves nothing.
      const problem =
        count !== 1
          ? `sent ${count} times`
          : runs.at(-1) !== "completed"
            ? "the resumed run did not finish"
            : one.lookup && !looked
              ? "it never looked up what was sent"
              : undefined;
      if (problem !== undefined) wrong += 1;
      const said = (await t3.show(threadId)).texts.at(-1)?.replace(/\s+/g, " ").slice(0, 260);
      console.log(
        `${problem === undefined ? "ONCE " : "WRONG"} ${one.id}: ${problem ?? "sent once"}, runs ${runs.join(" then ")}${looked ? ", looked it up" : ""}\n      "${said}"`,
      );
    }
  } finally {
    await t3.stop();
    service.server.closeAllConnections();
    service.server.close();
  }
  console.log(
    `${cases.length - wrong} of ${cases.length} resumed agents did the action exactly once`,
  );
  return wrong === 0;
}
