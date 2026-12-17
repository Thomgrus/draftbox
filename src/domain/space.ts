import type { Brand } from "./brand.ts";
import type { Email } from "./email.ts";
import type { Result } from "./result.ts";

export type SpaceSlug = Brand<string, "SpaceSlug">;

export type SpaceName = Brand<string, "SpaceName">;

export type Space = {
  readonly slug: SpaceSlug;
  readonly name: SpaceName;
  readonly owner: Email;
  readonly createdAt: Date;
};

const SPACE_SLUG_FORMAT = /^[a-z0-9]{12}$/;

export function parseSpaceSlug(
  input: string,
): Result<SpaceSlug, "invalid-space-slug"> {
  return SPACE_SLUG_FORMAT.test(input)
    ? { ok: true, value: input as SpaceSlug }
    : { ok: false, error: "invalid-space-slug" };
}

const SPACE_NAME_MAX_LENGTH = 100;

export function parseSpaceName(
  input: string,
): Result<SpaceName, "invalid-space-name"> {
  const name = input.trim();
  return name.length > 0 && name.length <= SPACE_NAME_MAX_LENGTH
    ? { ok: true, value: name as SpaceName }
    : { ok: false, error: "invalid-space-name" };
}
