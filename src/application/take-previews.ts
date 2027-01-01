import { LIMITS } from "../domain/limits.ts";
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

// The same site, which tells of each file that could not be read.
function telling(site: Site, told: (failure: unknown) => void): Site {
  return async (path) => {
    const served = await site(path);
    if (served?.kind !== "file") return served;
    const content = () =>
      served.content().catch((failure: unknown) => {
        told(failure);
        throw failure;
      });
    return { ...served, content };
  };
}

export function takePreviews(deps: {
  readonly previews: PreviewRepository;
  readonly versions: Pick<PrototypeVersionRepository, "latest">;
  readonly files: Pick<PrototypeFileStore, "read">;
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
      for (const prototypeId of (await missing()).slice(
        0,
        LIMITS.previewsPerRun,
      )) {
        if (!soon()) break;
        // As it is now, which may be newer than what was missing a picture.
        const version = await deps.versions.latest(prototypeId);
        if (version === undefined) continue;
        const { number } = version;
        const unread: unknown[] = [];
        const site = telling(siteOf(deps.files, version), (failure) =>
          unread.push(failure),
        );
        let shot: Shot;
        try {
          shot = await deps.camera.shoot(site);
        } catch (failure) {
          failures.push(failure);
          break;
        }
        if (unread.length > 0) {
          // Whatever came of it is no picture of this version, nor its fault.
          // The first tells what there is to know of the storage.
          failures.push(unread[0]);
        } else if (shot.kind === "taken") {
          await deps.previews.keep(prototypeId, number, shot.picture);
          taken += 1;
        } else {
          // A camera that was lost counts too: a page that brings it down
          // would otherwise keep every run from the others, for good.
          await deps.previews.noteFailure(prototypeId, number);
          const reason = shot.kind === "lost" ? "no-answer" : shot.reason;
          failed.push({ prototypeId, number, reason });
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
