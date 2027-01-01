import { LIMITS } from "../domain/limits.ts";
import type { VersionFile } from "../domain/version.ts";
import { knownGoodSite } from "./known-good-site.ts";
import type {
  Camera,
  PreviewRepository,
  PrototypeFileStore,
  PrototypeVersionRepository,
  Shot,
  Stopwatch,
} from "./ports/driven.ts";
import type { FailedPreview, TakePreviews } from "./ports/driving.ts";
import type { Site } from "./ports/site.ts";
import { siteOf } from "./site-of.ts";
import { within } from "./within.ts";

// The camera gave no picture of a page that is known to be good: it is out
// of order or set up wrong, and what it says of other pages tells nothing.
export class CameraOutOfOrderError extends Error {
  constructor(shot: Exclude<Shot, { kind: "taken" }>) {
    const lost = shot.kind === "lost";
    super(
      `the camera cannot picture a page that is known to be good: ${lost ? "no-answer" : shot.reason}`,
      lost ? { cause: shot.failure } : undefined,
    );
  }
}

type Unread = { readonly file: VersionFile; readonly failure: unknown };

// The same site, which tells of each file that could not be read to its
// end. One that whoever asked for it lets go of before is none of them.
function telling(site: Site, told: (unread: Unread) => void): Site {
  return async (path) => {
    const served = await site(path);
    if (served?.kind !== "file") return served;
    const { file, content } = served;
    function fail(failure: unknown): never {
      told({ file, failure });
      throw failure;
    }
    return {
      ...served,
      async content() {
        const reader = (await content().catch(fail)).getReader();
        return new ReadableStream({
          async pull(controller) {
            const { done, value } = await reader.read().catch(fail);
            if (done) controller.close();
            else controller.enqueue(value);
          },
          cancel: (reason) => reader.cancel(reason),
        });
      },
    };
  };
}

export function takePreviews(deps: {
  readonly previews: PreviewRepository;
  readonly versions: Pick<PrototypeVersionRepository, "latest">;
  readonly files: Pick<PrototypeFileStore, "read" | "missing">;
  readonly camera: Camera;
  readonly stopwatch: Stopwatch;
}): TakePreviews {
  const missing = () => deps.previews.missing(LIMITS.previewTries);
  return {
    async execute() {
      const soon = within(deps.stopwatch, LIMITS.previewRunTime);
      let taken = 0;
      const failed: FailedPreview[] = [];
      const failures: unknown[] = [];
      let inOrder = false;
      // Whether the camera is in order is asked once it fails, and once.
      async function ensureInOrder() {
        if (inOrder) return;
        const shot = await deps.camera.shoot(knownGoodSite);
        if (shot.kind !== "taken") throw new CameraOutOfOrderError(shot);
        inOrder = true;
      }
      for (const prototypeId of (await missing()).slice(
        0,
        LIMITS.previewsPerRun,
      )) {
        if (!soon()) break;
        // As it is now, which may be newer than what was missing a picture.
        const version = await deps.versions.latest(prototypeId);
        if (version === undefined) continue;
        const { number } = version;
        async function blame(reason: string) {
          await deps.previews.noteFailure(prototypeId, number);
          failed.push({ prototypeId, number, reason });
        }
        const unread: Unread[] = [];
        const site = telling(siteOf(deps.files, version), (each) =>
          unread.push(each),
        );
        let shot: Shot;
        try {
          shot = await deps.camera.shoot(site);
          if (shot.kind === "failed" && unread.length === 0) {
            await ensureInOrder();
          }
        } catch (failure) {
          failures.push(failure);
          break;
        }
        const [first] = unread;
        if (first !== undefined) {
          // Whatever came of it is no picture of this version. That is its
          // own fault when the storage answers that it has no such file: it
          // never will. When the storage fails at that too, the first
          // failure tells what there is to know of it.
          const gone = await deps.files
            .missing(
              prototypeId,
              unread.map(({ file }) => file),
            )
            .catch(() => []);
          if (gone.length > 0) await blame("file-missing");
          else failures.push(first.failure);
        } else if (shot.kind === "taken") {
          await deps.previews.keep(prototypeId, number, shot.picture);
          taken += 1;
        } else {
          // A camera that was lost counts too: a page that brings it down
          // would otherwise keep every run from the others, for good.
          await blame(shot.kind === "lost" ? "no-answer" : shot.reason);
        }
        if (shot.kind === "lost") {
          failures.push(shot.failure);
          break;
        }
      }
      return { taken, failed, left: (await missing()).length, failures };
    },
  };
}
