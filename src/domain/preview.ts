import type { Brand } from "./brand.ts";
import { LIMITS } from "./limits.ts";
import type { Result } from "./result.ts";

// What the entry page of a version looks like: one still WebP picture, of
// the size below and no heavier than the limits say.
export type PreviewPicture = Brand<Uint8Array<ArrayBuffer>, "PreviewPicture">;

// In pixels.
export const PREVIEW_SIZE = { width: 640, height: 400 } as const;

// How a WebP file begins that holds more than its pixels, the colours they
// are in for one, as a browser writes it: RIFF, how many bytes follow,
// WEBP, VP8X, how long what follows of that header is, its features, then
// the width and the height, each less one, on three bytes, the lowest first.
// The third is nothing for a size that two can hold.
const RIFF = 0x52494646;
const WEBP = 0x57454250;
const VP8X = 0x56503858;
const HEADER_LENGTH = 30;
const VP8X_LENGTH = 10;
// The features a still picture may tell of, each a bit: its colours, that
// it is seen through, and what is told of it. The others are that it moves
// and those that the format keeps for later, which are nothing.
const FEATURES = 0x3c;

function isPreviewPicture(
  input: Uint8Array<ArrayBuffer>,
): input is PreviewPicture {
  if (input.length < HEADER_LENGTH) return false;
  if (input.length > LIMITS.previewPictureSize) return false;
  const view = new DataView(input.buffer, input.byteOffset, input.length);
  return (
    view.getUint32(0) === RIFF &&
    view.getUint32(4, true) === input.length - 8 &&
    view.getUint32(8) === WEBP &&
    view.getUint32(12) === VP8X &&
    view.getUint32(16, true) === VP8X_LENGTH &&
    (view.getUint32(20, true) & ~FEATURES) === 0 &&
    view.getUint16(24, true) === PREVIEW_SIZE.width - 1 &&
    view.getUint8(26) === 0 &&
    view.getUint16(27, true) === PREVIEW_SIZE.height - 1 &&
    view.getUint8(29) === 0
  );
}

// Vouches for the header alone: what kind of file it is, its weight, its
// size, and that it stands still. What follows may be no picture, or nothing
// at all: only decoding it tells, the name of the next part would not, and a
// browser that cannot shows no picture, which harms nobody.
export function parsePreviewPicture(
  input: Uint8Array<ArrayBuffer>,
): Result<PreviewPicture, "invalid-preview-picture"> {
  return isPreviewPicture(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-preview-picture" };
}
