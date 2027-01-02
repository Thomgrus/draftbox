import { isPublic } from "../domain/prototype.ts";
import { type ClaimDeps, claimContents } from "./claim-contents.ts";
import type {
  PrototypeFileStore,
  PrototypeRepository,
} from "./ports/driven.ts";
import type { PublishTexts, PublishVersion } from "./ports/driving.ts";

// How long it waits, each time in turn, before it goes through a
// publication again that the sweep or another request on the same contents
// was in the way of, in milliseconds: a removal that goes well is over by
// then, and whoever asked is waiting.
const WAITS = [500, 1500];

export function publishTexts(
  deps: ClaimDeps & {
    readonly publishVersion: PublishVersion;
    readonly files: Pick<PrototypeFileStore, "send">;
    readonly prototypes: Pick<PrototypeRepository, "findById">;
    readonly publicLinks: boolean;
    // Resolves that many milliseconds later.
    readonly wait: (milliseconds: number) => Promise<unknown>;
  },
): PublishTexts {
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
        const claimed = await claimContents(deps, command);
        if (!claimed.ok) return claimed;
        const { missing, from } = claimed.value;
        await deps.files.send(
          prototypeId,
          [...held].flatMap(([hash, bytes]) =>
            missing
              .filter((content) => content.hash === hash)
              .map((content) => ({ content, bytes })),
          ),
          from,
        );
        return deps.publishVersion.execute(command);
      }

      async function published(
        waits: readonly number[],
      ): ReturnType<typeof once> {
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

      const answer = await published(WAITS);
      if (!answer.ok) return answer;
      // Read once it is published: who sees the version is known from then.
      const prototype = await deps.prototypes.findById(prototypeId);
      return {
        ok: true,
        value: {
          version: answer.value,
          public:
            prototype !== undefined && isPublic(prototype, deps.publicLinks),
        },
      };
    },
  };
}
