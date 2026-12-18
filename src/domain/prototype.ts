import type { Brand } from "./brand.ts";
import type { Result } from "./result.ts";
import type { SpaceSlug } from "./space.ts";

export type PrototypeId = Brand<string, "PrototypeId">;

export type PrototypeLabel = Brand<string, "PrototypeLabel">;

export type PrototypeFilePath = Brand<string, "PrototypeFilePath">;

// What links and access grants point to. It stays the same while the site it
// shows is replaced.
export type Prototype = {
  readonly id: PrototypeId;
  readonly spaceId: SpaceSlug;
  readonly label: PrototypeLabel;
  readonly createdAt: Date;
};

// A prototype is served from a subdomain named after its id, so that the
// root-relative links of its pages resolve inside it. The id therefore has to
// be a valid DNS label.
const PROTOTYPE_ID_FORMAT = /^[a-z0-9]{12}$/;

export function parsePrototypeId(
  input: string,
): Result<PrototypeId, "invalid-prototype-id"> {
  if (!PROTOTYPE_ID_FORMAT.test(input)) {
    return { ok: false, error: "invalid-prototype-id" };
  }
  // biome-ignore lint/plugin/no-type-assertion: this function is the check that earns the type
  return { ok: true, value: input as PrototypeId };
}

const PROTOTYPE_LABEL_MAX_LENGTH = 100;

export function parsePrototypeLabel(
  input: string,
): Result<PrototypeLabel, "invalid-prototype-label"> {
  const label = input.trim();
  if (!(label.length > 0 && label.length <= PROTOTYPE_LABEL_MAX_LENGTH)) {
    return { ok: false, error: "invalid-prototype-label" };
  }
  // biome-ignore lint/plugin/no-type-assertion: this function is the check that earns the type
  return { ok: true, value: label as PrototypeLabel };
}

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
  if (!isRelativeAndContained) {
    return { ok: false, error: "invalid-prototype-file-path" };
  }
  // biome-ignore lint/plugin/no-type-assertion: this function is the check that earns the type
  return { ok: true, value: input as PrototypeFilePath };
}
