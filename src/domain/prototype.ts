import type { Brand } from "./brand.ts";
import type { Result } from "./result.ts";
import type { SpaceSlug } from "./space.ts";

export type PrototypeId = Brand<string, "PrototypeId">;

export type PrototypeFilePath = Brand<string, "PrototypeFilePath">;

type PrototypeFile = {
  readonly path: PrototypeFilePath;
  readonly contentType: string;
};

export type Prototype = {
  readonly id: PrototypeId;
  readonly spaceId: SpaceSlug;
  readonly label: string;
  readonly source: string;
  readonly files: readonly PrototypeFile[];
  readonly createdAt: Date;
};

export function parsePrototypeFilePath(
  input: string,
): Result<PrototypeFilePath, "invalid-prototype-file-path"> {
  const isRelativeAndContained =
    !input.includes("\\") &&
    input
      .split("/")
      .every(
        (segment) => segment !== "" && segment !== "." && segment !== "..",
      );
  return isRelativeAndContained
    ? { ok: true, value: input as PrototypeFilePath }
    : { ok: false, error: "invalid-prototype-file-path" };
}
