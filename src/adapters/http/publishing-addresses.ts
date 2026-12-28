// Where a program that an agent runs publishes a folder, under the origin.

// The name of the script that does so, among the files the application
// serves.
export const PUBLISHER_FILE = "draftbox-publish.mjs";

// Where that script is. Its address stays the same whatever the
// version of the application, so that whoever was given it finds the one
// that goes with what answers there.
export const PUBLISHER = `/publishing/${PUBLISHER_FILE}`;

// The versions of the one prototype that the ticket of a request is for.
export const TICKETED_VERSIONS = "/publishing/versions";

// Whether such a program is answered at a path.
export function isPublishingAddress(path: string): boolean {
  return path.startsWith("/publishing/");
}
