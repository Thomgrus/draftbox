import { serve } from "../domain/serving.ts";
import type { PrototypeVersion } from "../domain/version.ts";
import type { PrototypeFileStore } from "./ports/driven.ts";
import type { Site } from "./ports/site.ts";

// The site that a version is, with its files read from the storage.
export function siteOf(
  files: Pick<PrototypeFileStore, "read">,
  version: PrototypeVersion,
): Site {
  return async (path) => {
    const served = serve(version.files, path);
    if (served?.kind !== "file") return served;
    const content = () => files.read(version.prototypeId, served.file);
    return { ...served, content };
  };
}
