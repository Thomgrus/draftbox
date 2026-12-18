import type { Brand } from "./brand.ts";
import type { Result } from "./result.ts";

export type SpaceSlug = Brand<string, "SpaceSlug">;

export type SpaceName = Brand<string, "SpaceName">;

export type Space = {
  readonly slug: SpaceSlug;
  readonly name: SpaceName;
  readonly createdAt: Date;
};

const SPACE_SLUG_FORMAT = /^[a-z0-9]{12}$/;

export function parseSpaceSlug(
  input: string,
): Result<SpaceSlug, "invalid-space-slug"> {
  if (!SPACE_SLUG_FORMAT.test(input)) {
    return { ok: false, error: "invalid-space-slug" };
  }
  // biome-ignore lint/plugin/no-type-assertion: this function is the check that earns the type
  return { ok: true, value: input as SpaceSlug };
}

const SPACE_NAME_MAX_LENGTH = 100;

export function parseSpaceName(
  input: string,
): Result<SpaceName, "invalid-space-name"> {
  const name = input.trim();
  if (!(name.length > 0 && name.length <= SPACE_NAME_MAX_LENGTH)) {
    return { ok: false, error: "invalid-space-name" };
  }
  // biome-ignore lint/plugin/no-type-assertion: this function is the check that earns the type
  return { ok: true, value: name as SpaceName };
}
