import type { Brand } from "./brand.ts";
import { LIMITS } from "./limits.ts";
import type { Result } from "./result.ts";
import { isPlainText } from "./text.ts";

export type SpaceSlug = Brand<string, "SpaceSlug">;

export type SpaceName = Brand<string, "SpaceName">;

export type Space = {
  readonly slug: SpaceSlug;
  readonly name: SpaceName;
  readonly createdAt: Date;
};

const SPACE_SLUG_FORMAT = /^[a-z0-9]{12}$/;

function isSpaceSlug(input: string): input is SpaceSlug {
  return SPACE_SLUG_FORMAT.test(input);
}

export function parseSpaceSlug(
  input: string,
): Result<SpaceSlug, "invalid-space-slug"> {
  return isSpaceSlug(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-space-slug" };
}

// Each stored space is read through this: a name that was taken once has to
// be taken for good.
function isSpaceName(input: string): input is SpaceName {
  return (
    input.length > 0 &&
    input.length <= LIMITS.spaceNameLength &&
    isPlainText(input)
  );
}

export function parseSpaceName(
  input: string,
): Result<SpaceName, "invalid-space-name"> {
  const name = input.trim();
  return isSpaceName(name)
    ? { ok: true, value: name }
    : { ok: false, error: "invalid-space-name" };
}

export function mayFoundSpace(owned: number): boolean {
  return owned < LIMITS.spacesPerOwner;
}

// The newest first, and those of one instant by slug.
export function newestFirst(spaces: readonly Space[]): readonly Space[] {
  return spaces.toSorted(
    (a, b) =>
      b.createdAt.getTime() - a.createdAt.getTime() ||
      a.slug.localeCompare(b.slug),
  );
}
