import { manifestOf } from "../domain/version.ts";
import type { Site } from "./ports/site.ts";
import { siteWith } from "./site-of.ts";

const PAGE = "<!doctype html><title>draftbox</title><p>draftbox</p>";
const files = manifestOf([
  {
    path: "index.html",
    hash: "11f6dd60bdbefa05aa7f32b588b1bac7a2e05997690fa04f99999af31d29ce9e",
    size: PAGE.length,
  },
]);

// A site of one small page that any camera in order pictures: one that does
// not is what is wrong, and no other site is to be blamed for it.
export const knownGoodSite: Site = async (path) =>
  files.ok
    ? siteWith(files.value, async () => new Blob([PAGE]).stream())(path)
    : undefined;
