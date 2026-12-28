import type { PrototypeFileStore } from "./ports/driven.ts";
import type {
  PrepareVersion,
  PublishTexts,
  PublishVersion,
} from "./ports/driving.ts";

// How long it waits, each time in turn, before it goes through a
// publication again that the sweep or another request on the same contents
// was in the way of, in milliseconds: a removal that goes well is over by
// then, and whoever asked is waiting.
const WAITS = [500, 1500];

export function publishTexts(deps: {
  readonly prepareVersion: PrepareVersion;
  readonly publishVersion: PublishVersion;
  readonly files: Pick<PrototypeFileStore, "send">;
  // Resolves that many milliseconds later.
  readonly wait: (milliseconds: number) => Promise<unknown>;
}): PublishTexts {
  return {
    async execute({ actor, prototypeId, files }) {
      const contents = await Promise.all(
        files.map(async ({ path, text }) => {
          const bytes = new TextEncoder().encode(text);
          const digest = await crypto.subtle.digest("SHA-256", bytes);
          return { path, hash: new Uint8Array(digest).toHex(), bytes };
        }),
      );
      // Each once, even when several paths share it.
      const held = new Map(contents.map(({ hash, bytes }) => [hash, bytes]));
      const command = {
        actor,
        prototypeId,
        files: contents.map(({ path, hash, bytes }) => ({
          path,
          hash,
          size: bytes.length,
        })),
      };

      async function once() {
        const prepared = await deps.prepareVersion.execute(command);
        if (!prepared.ok) return prepared;
        await deps.files.send(
          [...held].flatMap(([hash, bytes]) =>
            prepared.value
              .filter(({ content }) => content.hash === hash)
              .map(({ target }) => ({ target, bytes })),
          ),
        );
        return deps.publishVersion.execute(command);
      }

      async function published(
        waits: readonly number[],
      ): ReturnType<PublishTexts["execute"]> {
        const answer = await once();
        const [wait, ...longer] = waits;
        if (
          answer.ok ||
          wait === undefined ||
          (answer.error !== "removal-under-way" &&
            answer.error !== "files-missing")
        ) {
          return answer;
        }
        await deps.wait(wait);
        return published(longer);
      }

      return published(WAITS);
    },
  };
}
