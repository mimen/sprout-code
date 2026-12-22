import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { createInboxSubmissions, useInboxSession } from "./inboxSession";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it("sends each answer once, takes back the last, and returns what did not go out", async () => {
  const sent: string[] = [];
  const submissions = createInboxSubmissions(1_000);
  const submit = (id: string, error: string | null = null) =>
    submissions.submit({
      kind: "answer",
      label: id,
      closes: [id],
      dispatch: async () => {
        sent.push(id);
        return error;
      },
    });
  const closed = () => [...useInboxSession.getState().closed];

  submit("kept");
  submit("undone");
  expect(closed()).toEqual(["kept", "undone"]);
  expect(submissions.undoLatest()).toBe(true);
  expect(useInboxSession.getState()).toMatchObject({ returned: "undone" });
  submit("refused", "This request changed or closed.");
  await vi.advanceTimersByTimeAsync(1_000);
  expect(sent).toEqual(["kept", "refused"]);
  expect(closed()).toEqual([]);
  expect(useInboxSession.getState().errors.get("refused")).toBe("This request changed or closed.");
  // Only an undo changes what is open to read.
  expect(useInboxSession.getState().returned).toBeNull();
  expect(submissions.undoLatest()).toBe(false);

  submit("leaving");
  submissions.flush();
  submissions.flush();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(sent).toEqual(["kept", "refused", "leaving"]);
});
