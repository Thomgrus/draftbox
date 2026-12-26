// What the script of the page of a prototype and the page agree on: the
// script says nothing of its own, and shows a text that the page holds
// for it, in the language of the page, in the attribute data-<key> of
// the form.

// What keeps a version from being published and that whoever publishes
// can set right, as the API names it.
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

// What a publication is doing, in the order it does it.
export type Phase = "reading" | "sending" | "publishing";

// no-folder: the browser gave files without the folder they are in.
export type PublicationText =
  | Phase
  | "published"
  | "cancelled"
  | "unsent"
  | "busy"
  | "failed"
  | "no-folder"
  | Refusal;
