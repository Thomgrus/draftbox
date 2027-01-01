import { serve } from "../domain/serving.ts";
import type {
  Manifest,
  PrototypeVersion,
  VersionFile,
} from "../domain/version.ts";
import type { PrototypeFileStore } from "./ports/driven.ts";
import type { Site } from "./ports/site.ts";

// The site made of these files, whose bytes read gives.
export function siteWith(
  files: Manifest,
  read: (file: VersionFile) => Promise<ReadableStream<Uint8Array>>,
): Site {
  return async (path) => {
    const served = serve(files, path);
    if (served?.kind !== "file") return served;
    return { ...served, content: () => read(served.file) };
  };
}

// The site that a version is, with its files read from the storage.
export const siteOf = (
  files: Pick<PrototypeFileStore, "read">,
  version: PrototypeVersion,
): Site =>
  siteWith(version.files, (file) => files.read(version.prototypeId, file));
