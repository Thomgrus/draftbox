import type { Brand } from "./brand.ts";
import { LIMITS } from "./limits.ts";
import type { Result } from "./result.ts";
import { isPlainText, isSeenText } from "./text.ts";

export type SpaceSlug = Brand<string, "SpaceSlug">;

// A name that someone can see something of, as every new one is.
export type SeenSpaceName = Brand<string, "SeenSpaceName">;

// The name of a stored space, which may be from before that was asked.
export type SpaceName = SeenSpaceName | Brand<string, "SpaceName">;

export type Space = {
  readonly slug: SpaceSlug;
  readonly name: SpaceName;
  readonly createdAt: Date;
};

// What someone may do about spaces of their own: create more, publish in
// those they have and create none, or neither.
export type Standing = "creator" | "owner" | "neither";

// What someone can view in a space.
export type Holdings = {
  // How many prototypes, one at least.
  readonly prototypes: number;
  // When the last version of any of them was published. Undefined while
  // none has a version.
  readonly published: Date | undefined;
};

// A space as one of a list of someone's.
export type ListedSpace = {
  readonly space: Space;
  // Undefined while there is nothing in it for them to view.
  readonly holds: Holdings | undefined;
};

// A space that is about to be stored.
export type NewSpace = Space & { readonly name: SeenSpaceName };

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

function isSpaceName(input: string): input is SpaceName {
  return (
    input.length > 0 &&
    input.length <= LIMITS.spaceNameLength &&
    isPlainText(input)
  );
}

// Each stored space is read through this: a name that was taken once has to
// be taken for good.
export function parseStoredSpaceName(
  input: string,
): Result<SpaceName, "invalid-space-name"> {
  return isSpaceName(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-space-name" };
}

function isSeenSpaceName(input: string): input is SeenSpaceName {
  return isSpaceName(input) && isSeenText(input);
}

export function parseSpaceName(
  input: string,
): Result<SeenSpaceName, "invalid-space-name"> {
  const name = input.trim();
  return isSeenSpaceName(name)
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
