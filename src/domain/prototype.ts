import type { Brand } from "./brand.ts";
import type { Result } from "./result.ts";
import type { SpaceSlug } from "./space.ts";
import { isPlainText } from "./text.ts";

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

function isPrototypeId(input: string): input is PrototypeId {
  return PROTOTYPE_ID_FORMAT.test(input);
}

export function parsePrototypeId(
  input: string,
): Result<PrototypeId, "invalid-prototype-id"> {
  return isPrototypeId(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-prototype-id" };
}

const PROTOTYPE_LABEL_MAX_LENGTH = 100;

function isPrototypeLabel(input: string): input is PrototypeLabel {
  return (
    input.length > 0 &&
    input.length <= PROTOTYPE_LABEL_MAX_LENGTH &&
    isPlainText(input)
  );
}

export function parsePrototypeLabel(
  input: string,
): Result<PrototypeLabel, "invalid-prototype-label"> {
  const label = input.trim();
  return isPrototypeLabel(label)
    ? { ok: true, value: label }
    : { ok: false, error: "invalid-prototype-label" };
}

const PROTOTYPE_FILE_PATH_MAX_LENGTH = 512;
// What a URL path cannot carry as it is, a backslash, and control characters.
const UNSERVABLE_CHARACTER = /[?#%\\\p{Cc}]/u;

// A path is stored for as long as its version and becomes part of a URL, so
// it has one spelling only: well-formed, composed (NFC) Unicode.
function isPrototypeFilePath(input: string): input is PrototypeFilePath {
  return (
    input.length <= PROTOTYPE_FILE_PATH_MAX_LENGTH &&
    input.isWellFormed() &&
    input === input.normalize("NFC") &&
    !UNSERVABLE_CHARACTER.test(input) &&
    input
      .split("/")
      .every((segment) => segment !== "" && segment !== "." && segment !== "..")
  );
}

export function parsePrototypeFilePath(
  input: string,
): Result<PrototypeFilePath, "invalid-prototype-file-path"> {
  return isPrototypeFilePath(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-prototype-file-path" };
}
