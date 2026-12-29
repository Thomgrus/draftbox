import { type ClaimDeps, claimContents } from "./claim-contents.ts";
import type { PrototypeFileStore } from "./ports/driven.ts";
import type { PrepareVersion } from "./ports/driving.ts";

export function prepareVersion(
  deps: ClaimDeps & {
    readonly files: Pick<PrototypeFileStore, "uploadTarget">;
  },
): PrepareVersion {
  return {
    async execute(command) {
      const claimed = await claimContents(deps, command);
      if (!claimed.ok) return claimed;
      const { missing, from } = claimed.value;
      const uploads = await Promise.all(
        missing.map(async (content) => ({
          content,
          target: await deps.files.uploadTarget(
            command.prototypeId,
            content,
            from,
          ),
        })),
      );
      return { ok: true, value: uploads };
    },
  };
}
