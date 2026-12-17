import type { Brand } from "./brand.ts";
import type { Result } from "./result.ts";
import type { SpaceSlug } from "./space.ts";

export type DraftId = Brand<string, "DraftId">;

export type DraftFilePath = Brand<string, "DraftFilePath">;

export type DraftFile = {
  readonly path: DraftFilePath;
  readonly contentType: string;
};

export type Draft = {
  readonly id: DraftId;
  readonly spaceId: SpaceSlug;
  readonly label: string;
  readonly source: string;
  readonly files: readonly DraftFile[];
  readonly createdAt: Date;
};

export function parseDraftFilePath(
  input: string,
): Result<DraftFilePath, "invalid-draft-file-path"> {
  const isRelativeAndContained =
    !input.includes("\\") &&
    input
      .split("/")
      .every(
        (segment) => segment !== "" && segment !== "." && segment !== "..",
      );
  return isRelativeAndContained
    ? { ok: true, value: input as DraftFilePath }
    : { ok: false, error: "invalid-draft-file-path" };
}
