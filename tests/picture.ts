import {
  type PreviewPicture,
  parsePreviewPicture,
} from "../src/domain/preview.ts";
import { unwrap } from "./unwrap.ts";

const HEADER = 30;

// A WebP file as a browser writes the picture of a page, in latin1 and
// byte by byte as its specification spells it, whose pixels are as many
// bytes of filling.
export function webp({
  riff = "RIFF",
  uncounted = 8,
  webp = "WEBP",
  kind = "VP8X",
  length = 10,
  features = 0x20,
  width = 640,
  height = 400,
  pixels = 100,
  filling = 0,
} = {}): Uint8Array<ArrayBuffer> {
  const bytes = Buffer.alloc(HEADER + pixels, filling);
  bytes.write(riff, 0, "latin1");
  bytes.writeUInt32LE(bytes.length - uncounted, 4);
  bytes.write(webp, 8, "latin1");
  bytes.write(kind, 12, "latin1");
  bytes.writeUInt32LE(length, 16);
  bytes.writeUInt32LE(features, 20);
  bytes.writeUIntLE(width - 1, 24, 3);
  bytes.writeUIntLE(height - 1, 27, 3);
  return new Uint8Array(bytes);
}

// One that tells from another by what fills it.
export const pictureOf = (filling: number): PreviewPicture =>
  unwrap(parsePreviewPicture(webp({ filling })));
