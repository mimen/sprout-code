import { StrictMode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { cdp } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { AudioPreview } from "./AudioPreview";

describe("AudioPreview", () => {
  it("cancels the metadata request when an audio chip closes", async () => {
    const session = cdp();
    const paused = vi.fn<(event: { networkId?: string }) => void>();
    const failed = vi.fn();
    session.on("Fetch.requestPaused", paused);
    session.on("Network.loadingFailed", failed);
    await session.send("Network.enable");
    try {
      await session.send("Fetch.enable", { patterns: [{ urlPattern: "*/pending-audio.mp3" }] });
      await using screen = await render(
        <StrictMode>
          <AudioPreview src="/pending-audio.mp3" name="pending-audio.mp3" compact />
        </StrictMode>,
      );
      await vi.waitFor(() => expect(paused).toHaveBeenCalledTimes(1));
      const requestId = paused.mock.calls[0]![0].networkId;
      expect(requestId).toBeDefined();
      await screen.unmount();
      await vi.waitFor(() =>
        expect(failed).toHaveBeenCalledWith(expect.objectContaining({ requestId, canceled: true })),
      );
    } finally {
      session.off("Fetch.requestPaused", paused);
      session.off("Network.loadingFailed", failed);
      await session.send("Fetch.disable");
      await session.send("Network.disable");
    }
  });
});

function silentWavUrl(seconds: number) {
  const rate = 8000;
  const samples = rate * seconds;
  const bytes = new Uint8Array(44 + samples).fill(128);
  const view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) =>
    [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  text(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  text(36, "data");
  view.setUint32(40, samples, true);
  return URL.createObjectURL(new Blob([bytes], { type: "audio/wav" }));
}

it("keeps both inline tracks playing by default when comparing recordings across threads", async () => {
  await using first = await render(<AudioPreview compact name="a.wav" src={silentWavUrl(30)} />);
  await using second = await render(<AudioPreview compact name="b.wav" src={silentWavUrl(30)} />);
  const a = first.container.querySelector("audio")!;
  const b = second.container.querySelector("audio")!;

  a.currentTime = 12;
  await first.getByRole("button", { name: "Play a.wav" }).click();
  await expect.element(first.getByRole("button", { name: "Pause a.wav" })).toBeVisible();

  await second.getByRole("button", { name: "Play b.wav" }).click();
  await expect.element(second.getByRole("button", { name: "Pause b.wav" })).toBeVisible();
  await expect.poll(() => b.currentTime).toBeGreaterThan(0.5);
  expect(a.paused).toBe(false);
  expect(b.paused).toBe(false);
  await expect.element(first.getByRole("button", { name: "Pause a.wav" })).toBeVisible();
});
