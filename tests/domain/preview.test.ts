import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { parsePreviewPicture } from "../../src/domain/preview.ts";
import { webp } from "../picture.ts";

const REFUSED = { ok: false, error: "invalid-preview-picture" };
const HEADER = 30;
// In bytes, header and all.
const HEAVIEST = 256 * 1024;

describe("PreviewPicture", () => {
  test.each([
    ["of a page", webp()],
    ["with nothing but its header", webp({ pixels: 0 })],
    ["as heavy as may be", webp({ pixels: HEAVIEST - HEADER })],
    ["that has other features than moving", webp({ features: 0x3c })],
  ])("is a WebP picture %s", (_, bytes) => {
    expect(parsePreviewPicture(bytes)).toEqual({ ok: true, value: bytes });
  });

  test("is read wherever its bytes are in what holds them", () => {
    const bytes = webp();
    const around = new Uint8Array(bytes.length + 7);
    around.set(bytes, 3);
    const within = around.subarray(3, 3 + bytes.length);

    expect(parsePreviewPicture(within)).toEqual({ ok: true, value: within });
  });

  test.each([
    ["nothing", new Uint8Array()],
    ["cut in its header", webp({ pixels: 0 }).subarray(0, HEADER - 1)],
    ["heavier", webp({ pixels: HEAVIEST - HEADER + 1 })],
    ["another container", webp({ riff: "RIFX" })],
    ["another kind of RIFF", webp({ webp: "WAVE" })],
    ["another header", webp({ kind: "VP8L" })],
    ["longer than it tells", webp({ uncounted: 9 })],
    ["shorter than it tells", webp({ uncounted: 7 })],
    ["one that moves", webp({ features: 0x22 })],
    ["wider", webp({ width: 641 })],
    ["as wide in its lowest bytes alone", webp({ width: 640 + 0x10000 })],
    ["less high", webp({ height: 399 })],
    ["as high in its lowest bytes alone", webp({ height: 400 + 0x10000 })],
  ])("is not %s", (_, bytes) => {
    expect(parsePreviewPicture(bytes)).toEqual(REFUSED);
  });

  test("is never what someone wrote at random", async () => {
    await fc.assert(
      fc.property(fc.uint8Array({ maxLength: 2 * HEADER }), (bytes) => {
        expect(parsePreviewPicture(new Uint8Array(bytes))).toEqual(REFUSED);
      }),
    );
  });
});
