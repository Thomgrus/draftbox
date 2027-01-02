import type { Camera, Shot } from "../../application/ports/driven.ts";
import type { Site } from "../../application/ports/site.ts";
import { LIMITS } from "../../domain/limits.ts";
import { PREVIEW_SIZE, parsePreviewPicture } from "../../domain/preview.ts";
import type { CameraOrigin } from "./settings.ts";

// The camera answered with a status that says nothing of the site it was to
// picture: it is no camera, or does not take the requests of this adapter.
export class CameraRefusalError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(String(status));
    this.status = status;
  }
}

// What a site is opened in: a window twice the size of the picture, which
// holds what a page shows on a computer, and a second for what it draws once
// it is loaded. Whoever opens it wants no motion: a page that heeds that shows
// what it settles to, not the middle of its entrance, and is at rest when
// its window shrinks for a moment, as the capture has it do. One that is busy
// drawing, and loads again on seeing that, leaves the capture without an end.
const SHOT = {
  width: String(PREVIEW_SIZE.width * 2),
  height: String(PREVIEW_SIZE.height * 2),
  deviceScaleFactor: "0.5",
  clip: "true",
  format: "webp",
  quality: "75",
  waitDelay: "1s",
  emulatedMediaFeatures: '{"prefers-reduced-motion":"reduce"}',
};

// The statuses that a site may be the cause of, with every one from 500 on:
// a page that the camera cannot load, or that leads where it may not go.
// Whatever else goes wrong there says 503, out of time or of memory.
const MAY_BE_THE_SITE = [400, 403, 409];

// The first bytes of an answer, one more than most at least when it has
// more: what answers opened a page that a stranger wrote, and may send
// without end.
async function firstBytes({ body }: Response, most: number) {
  if (body === null) return new Uint8Array();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  for await (const part of body) {
    parts.push(part);
    length += part.length;
    if (length > most) break;
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

// Pictures sites with a Gotenberg, which opens them in a browser. show has a
// site answer where that Gotenberg reaches it and tells where, and rejects
// when there is no Gotenberg. patience is how long a shot may take, in
// milliseconds: more than Gotenberg gives itself, which is then the one that
// tells what went wrong. What it says of a failure is not read: it spells
// what the page asked for.
export function gotenbergCamera(
  camera: CameraOrigin,
  patience: number,
  show: (
    site: Site,
  ) => Promise<{ readonly origin: string; readonly stop: () => Promise<void> }>,
): Camera {
  async function ask(url: string) {
    const body = new FormData();
    for (const [name, value] of Object.entries({ url, ...SHOT })) {
      body.set(name, value);
    }
    const answer = await fetch(`${camera}/forms/chromium/screenshot/url`, {
      method: "POST",
      body,
      redirect: "manual",
      signal: AbortSignal.timeout(patience),
    });
    return {
      ok: answer.ok,
      status: answer.status,
      bytes: await firstBytes(answer, LIMITS.previewPictureSize),
    };
  }

  return {
    async shoot(site): Promise<Shot> {
      const shown = await show(site);
      try {
        const answer = await ask(`${shown.origin}/`).catch(
          (failure: unknown) => ({ failure }),
        );
        if ("failure" in answer) {
          return { kind: "lost", failure: answer.failure };
        }
        const { ok, status, bytes } = answer;
        if (ok) {
          const picture = parsePreviewPicture(bytes);
          return picture.ok
            ? { kind: "taken", picture: picture.value }
            : { kind: "failed", reason: picture.error };
        }
        if (status >= 500 || MAY_BE_THE_SITE.includes(status)) {
          return { kind: "failed", reason: String(status) };
        }
        throw new CameraRefusalError(status);
      } finally {
        await shown.stop();
      }
    },
  };
}
