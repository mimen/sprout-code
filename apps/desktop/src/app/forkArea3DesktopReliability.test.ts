import { describe, expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Option from "effect/Option";

import { forkWatchPromptRendererDisconnect } from "../ssh/forkSshPromptDisconnect.ts";
import {
  forkMakeAuthReturnWindowOpener,
  forkResolveAuthReturnWindow,
} from "./forkProviderAuthReturn.ts";

describe("Area 3 desktop reliability fixes (N1/N3)", () => {
  it("N1: cancels SSH password prompt on renderer did-navigate and render-process-gone, and tolerates minimal mocks", () => {
    const minimalCleanup = forkWatchPromptRendererDisconnect(
      { isDestroyed: () => false, webContents: {} },
      () => {},
    );
    expect(() => minimalCleanup()).not.toThrow();

    const listeners = new Map<string, Set<() => void>>();
    let disconnects = 0;
    const cleanup = forkWatchPromptRendererDisconnect(
      {
        isDestroyed: () => false,
        webContents: {
          on: (event: string, fn: () => void) => {
            const set = listeners.get(event) ?? new Set();
            set.add(fn);
            listeners.set(event, set);
          },
          removeListener: (event: string, fn: () => void) => {
            listeners.get(event)?.delete(fn);
          },
        },
      },
      () => {
        disconnects += 1;
      },
    );

    expect(listeners.get("did-navigate")?.size).toBe(1);
    expect(listeners.get("render-process-gone")?.size).toBe(1);

    for (const fn of listeners.get("did-navigate") ?? []) fn();
    expect(disconnects).toBe(1);

    for (const fn of listeners.get("render-process-gone") ?? []) fn();
    expect(disconnects).toBe(2);

    cleanup();
    expect(listeners.get("did-navigate")?.size).toBe(0);
    expect(listeners.get("render-process-gone")?.size).toBe(0);
  });

  it.effect(
    "N3: resolves existing window or waits for windowReady and opens main window for OAuth return links",
    () =>
      Effect.gen(function* () {
        const fakeWin = { id: 42 } as unknown as Electron.BrowserWindow;
        const windowReady = yield* Deferred.make<void>();
        let opened = 0;
        const opener = forkMakeAuthReturnWindowOpener(
          windowReady,
          Effect.sync(() => {
            opened += 1;
            return fakeWin;
          }),
        );

        const fiber = yield* Effect.forkChild(
          forkResolveAuthReturnWindow(
            {
              currentMainOrFirst: Effect.succeedNone,
            } as unknown as Parameters<typeof forkResolveAuthReturnWindow>[0],
            opener,
          ),
        );
        yield* Effect.yieldNow;
        expect(opened).toBe(0);

        yield* Deferred.succeed(windowReady, undefined);
        const resolved = yield* Fiber.join(fiber);
        expect(Option.getOrUndefined(resolved)).toBe(fakeWin);
        expect(opened).toBe(1);
      }),
  );
});
