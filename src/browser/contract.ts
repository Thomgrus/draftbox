// What the script of the page of a prototype and the page agree on: the
// script says nothing of its own, and shows a text that the page holds
// for it, in the language of the page, in the attribute data-<key> of
// the form.

// The codes below are those of the API: json-answers.ts fails to compile
// when the script reads of a call a code that the call cannot answer with
// before it stores anything.

// What keeps a version from being published and that whoever publishes
// can set right.
export const REFUSALS = [
  "too-many-files",
  "file-too-large",
  "version-too-large",
  "invalid-prototype-file-path",
  "duplicate-file-path",
  "missing-entry-page",
  "prototype-not-found",
  "unauthenticated",
] as const;

export type Refusal = (typeof REFUSALS)[number];

// What the API answers a publication with when a content is not there,
// which the script sends before it asks again.
export const FILES_MISSING = "files-missing";

// What it answers, when asked which contents are missing, while it is
// removing one of them: asked again a moment later, it asks for it.
export const REMOVING = "removal-under-way";

// What it answers a request that it takes no further, beside the
// refusals: whatever was asked, nothing was stored.
export const TURNED_DOWN = [
  "invalid-request",
  "cross-origin",
  "not-found",
  "request-too-large",
  "too-many-calls",
  "invalid-content-hash",
  "invalid-file-size",
] as const;

// The codes that the script reads of each call.
export type ReadCodes = {
  readonly prepare: Refusal | typeof REMOVING;
  readonly publish:
    | Refusal
    | typeof FILES_MISSING
    | (typeof TURNED_DOWN)[number];
};

// What names, in an address of the page of a prototype, where it says that
// its latest version is online, and where it lists them all.
export const latestAnchor = (version: number) => `version-${version}`;
export const VERSIONS_ANCHOR = "versions";

// What a publication is doing, in the order it does it.
// waiting: for the application to be done removing a content.
export type Phase = "reading" | "waiting" | "sending" | "publishing";

// no-folder: the browser gave files without the folder they are in.
export type PublicationText =
  | Phase
  | "published"
  | "unchanged"
  | "cancelled"
  | "unreadable"
  | "unsent"
  | "unknown"
  | "removing"
  | "failed"
  | "no-folder"
  | Refusal;
