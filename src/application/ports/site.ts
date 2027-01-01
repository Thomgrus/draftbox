import type { Served } from "../../domain/serving.ts";

// A file comes with the way to its bytes, which are read only when content is
// called: who has the file's content already needs none of them.
export type ServedContent =
  | (Extract<Served, { kind: "file" }> & {
      readonly content: () => Promise<ReadableStream<Uint8Array>>;
    })
  | Extract<Served, { kind: "redirect" }>;

// What one version answers to a request for path, the decoded path of the
// URL without its leading slash. undefined when no file answers it.
export type Site = (path: string) => Promise<ServedContent | undefined>;
