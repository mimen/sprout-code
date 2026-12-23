import type { AuthSessionState } from "@t3tools/contracts";
import { beforeEach, expect, it, vi } from "vite-plus/test";

import { render } from "../../../test/render";

const server = vi.hoisted(() => ({ submit: vi.fn() }));

vi.mock(import("../../environments/primary"), async (original) => ({
  ...(await original()),
  submitServerAuthCredential: server.submit,
}));

import { PairingRouteSurface } from "./PairingRouteSurface";

const auth = {
  policy: "remote-reachable",
  bootstrapMethods: ["one-time-token"],
  sessionMethods: ["browser-session-cookie"],
  sessionCookieName: "t3_session",
} as unknown as AuthSessionState["auth"];

beforeEach(() => {
  server.submit.mockReset().mockResolvedValue(undefined);
});

it("pairs from a link opened in a tab that is already on the pairing page", async () => {
  const before = window.location.href;
  await using _screen = await render(
    <PairingRouteSurface auth={auth} onAuthenticated={() => undefined} />,
  );
  expect(server.submit).not.toHaveBeenCalled();
  // The same page with another hash: the browser changes the address and loads nothing.
  window.location.hash = "#token=one-time-from-link";
  await vi.waitFor(() =>
    expect(server.submit).toHaveBeenCalledExactlyOnceWith("one-time-from-link"),
  );
  // The one-time token must not stay in the address bar or the history.
  await vi.waitFor(() => expect(window.location.href).not.toContain("one-time-from-link"));
  window.history.replaceState(null, "", before);
});
