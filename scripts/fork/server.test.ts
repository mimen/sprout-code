// oxlint-disable t3code/no-test-timeout-or-unreasoned-skip -- A real server and its agents take longer than the unit ceiling to start.
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { startTestServer, until, type TestServer } from "./testServer.ts";

// One real server for the whole file: starting it is most of the time these take.
describe("the fork's jobs run in a real server", () => {
  let server: TestServer;
  let project: string;
  beforeAll(async () => {
    server = await startTestServer({ legacyName: "  Studio Mac  " });
    project = server.project("work");
    await server.cli(["project", "add", project]);
  }, 90_000);
  afterAll(() => server?.stop());

  it("migrates the saved name on startup before the first settings edit", () => {
    expect(server.settings().environmentName).toBe("Studio Mac");
    expect(server.settings()).not.toHaveProperty("forkEnvironmentName");
  });

  it("tells the assigner's thread about a new thread", async () => {
    const assigner = await server.start(project, "Assign threads");
    server.updateSettings({ forkNewThreadNotifyThreadId: assigner });
    const created = await server.start(project, "Plan the trip");
    const notice = await until("the new thread to be announced", async () => {
      const { texts } = await server.show(assigner);
      return texts.find((text) => text.includes(created));
    });
    expect(notice).toContain("Plan the trip");
  }, 90_000);

  it("brings back an agent whose process is killed mid-turn", async () => {
    const before = new Set(server.agents());
    const thread = await server.start(project, "A long answer", {
      provider: "forkReplay",
      model: "bench-stream",
    });
    // A launch record can precede the first turn. Wait for Replay to stream into
    // this thread so the test cannot kill a provider probe or a starting session.
    const agent = await until("the first Replay response", async () => {
      const { texts } = await server.show(thread);
      if (!texts.some((text) => text.includes("Step 1:"))) return undefined;
      const started = server.agents().filter((pid) => !before.has(pid));
      return started.length === 1 && server.runs(thread)[0]?.status === "running"
        ? started[0]
        : undefined;
    });
    expect(server.agents()).toContain(agent);
    process.kill(agent, "SIGKILL");
    // A resume waits while the machine is swamped, and running these checks can swamp it.
    const resumed = await until(
      "the thread to resume",
      () => {
        const runs = server.runs(thread);
        return runs[1]?.status === "running" ? runs : undefined;
      },
      240,
    ).catch((error: unknown) => {
      throw new Error([String(error), ...server.logged("crash resume")].join("\n"));
    });
    expect(resumed.map((run) => run.status)).toEqual(["failed", "running"]);
    expect(resumed[1]!.prompt).toContain("process stopped unexpectedly");
  }, 300_000);
});
