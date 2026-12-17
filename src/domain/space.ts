import type { Brand } from "./brand.ts";
import type { Email } from "./email.ts";
import type { Result } from "./result.ts";

export type SpaceSlug = Brand<string, "SpaceSlug">;

export type Space = {
  readonly slug: SpaceSlug;
  readonly name: string;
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
