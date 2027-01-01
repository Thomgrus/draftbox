import type { Brand } from "./brand.ts";
import { LIMITS } from "./limits.ts";
import type { Result } from "./result.ts";
import type { SpaceSlug } from "./space.ts";
import { isPlainText, isSeenText } from "./text.ts";

export type PrototypeId = Brand<string, "PrototypeId">;

// A label that someone can see something of, as every new one is.
export type SeenPrototypeLabel = Brand<string, "SeenPrototypeLabel">;

// The label of a stored prototype, which may be from before that was asked.
export type PrototypeLabel =
  SeenPrototypeLabel | Brand<string, "PrototypeLabel">;

export type PrototypeFilePath = Brand<string, "PrototypeFilePath">;

// Whom a prototype opens to: the people it is shared with alone or, since
// its owner made it public, anyone who has its address too.
export type OpenTo =
  | { readonly kind: "invited" }
  | { readonly kind: "anyone"; readonly since: Date };

// What links and access grants point to. It stays the same while the site it
// shows is replaced.
export type Prototype = {
  readonly id: PrototypeId;
  readonly spaceId: SpaceSlug;
  readonly label: PrototypeLabel;
  readonly createdAt: Date;
  readonly openTo: OpenTo;
};

// A prototype that is about to be stored. None is public from the start.
export type NewPrototype = Prototype & {
  readonly label: SeenPrototypeLabel;
  readonly openTo: { readonly kind: "invited" };
};

// Whether anyone who has the address of the prototype opens it, where an
// installation says with publicLinks whether it lets any be public.
export function isPublic(
  { openTo }: Pick<Prototype, "openTo">,
  publicLinks: boolean,
): boolean {
  return publicLinks && openTo.kind === "anyone";
}

// The newest first, and those of one instant by id.
export function newestFirst(
  prototypes: readonly Prototype[],
): readonly Prototype[] {
  return prototypes.toSorted(
    (a, b) =>
      b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id),
  );
}

// A prototype is served from a subdomain named after its id, so that the
// root-relative links of its pages resolve inside it. The id therefore has to
// be a valid DNS label.
export const PROTOTYPE_ID_LENGTH = 12;
const PROTOTYPE_ID_FORMAT = new RegExp(`^[a-z0-9]{${PROTOTYPE_ID_LENGTH}}$`);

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

function isPrototypeLabel(input: string): input is PrototypeLabel {
  return (
    input.length > 0 &&
    input.length <= LIMITS.prototypeLabelLength &&
    isPlainText(input)
  );
}

// Each stored prototype is read through this: a label that was taken once
// has to be taken for good.
export function parseStoredPrototypeLabel(
  input: string,
): Result<PrototypeLabel, "invalid-prototype-label"> {
  return isPrototypeLabel(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-prototype-label" };
}

function isSeenPrototypeLabel(input: string): input is SeenPrototypeLabel {
  return isPrototypeLabel(input) && isSeenText(input);
}

export function parsePrototypeLabel(
  input: string,
): Result<SeenPrototypeLabel, "invalid-prototype-label"> {
  const label = input.trim();
  return isSeenPrototypeLabel(label)
    ? { ok: true, value: label }
    : { ok: false, error: "invalid-prototype-label" };
}

// What a URL path cannot carry as it is, a backslash, and control characters.
const UNSERVABLE_CHARACTER = /[?#%\\\p{Cc}]/u;

// The folder at the root of a prototype's address where draftbox itself
// answers. No file of a prototype lives there.
export const RESERVED_FOLDER = ".draftbox";

// A path is stored for as long as its version and becomes part of a URL, so
// it has one spelling only: well-formed, composed (NFC) Unicode.
function isPrototypeFilePath(input: string): input is PrototypeFilePath {
  return (
    input.split("/", 1)[0] !== RESERVED_FOLDER &&
    input.length <= LIMITS.prototypeFilePathLength &&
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

// Nothing can add to the files of a prototype through an upload target
// counted from this instant or before: each has stopped working. So it is
// with the prototypes deleted by then, and the contents claimed by then.
export function sweptSince(now: Date): Date {
  return new Date(now.getTime() - LIMITS.uploadTime - LIMITS.sweepMargin);
}

export function mayAddPrototype(held: number): boolean {
  return held < LIMITS.prototypesPerSpace;
}
