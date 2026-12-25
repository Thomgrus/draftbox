// The addresses of the pages, and of what they send their forms to. A page
// links to nothing that is not spelled here.
export { SIGN_IN } from "../sign-in-addresses.ts";

export const HOME = "/";
export const SPACES = "/spaces";
export const PREFERENCES = "/preferences";
export const SIGN_OUT = "/sign-out";
export const ASSET = "/assets/:version/:name";

// Where a file of the pages is served, for as long as no file changes.
export function assetPath(version: string, name: string): string {
  return `/assets/${version}/${name}`;
}
