import { parsePrototypeFilePath } from "./prototype.ts";
import type { Manifest, VersionFile } from "./version.ts";

const CONTENT_TYPES: ReadonlyMap<string, string> = new Map([
  ["html", "text/html; charset=utf-8"],
  ["htm", "text/html; charset=utf-8"],
  ["css", "text/css; charset=utf-8"],
  ["js", "text/javascript; charset=utf-8"],
  ["mjs", "text/javascript; charset=utf-8"],
  ["json", "application/json; charset=utf-8"],
  ["map", "application/json; charset=utf-8"],
  ["webmanifest", "application/manifest+json; charset=utf-8"],
  ["xml", "application/xml; charset=utf-8"],
  ["txt", "text/plain; charset=utf-8"],
  ["svg", "image/svg+xml"],
  ["png", "image/png"],
  ["jpg", "image/jpeg"],
  ["jpeg", "image/jpeg"],
  ["gif", "image/gif"],
  ["webp", "image/webp"],
  ["avif", "image/avif"],
  ["ico", "image/x-icon"],
  ["woff", "font/woff"],
  ["woff2", "font/woff2"],
  ["ttf", "font/ttf"],
  ["otf", "font/otf"],
  ["pdf", "application/pdf"],
  ["mp4", "video/mp4"],
  ["webm", "video/webm"],
  ["mp3", "audio/mpeg"],
  ["wasm", "application/wasm"],
]);

const UNKNOWN_CONTENT_TYPE = "application/octet-stream";
// What follows the last dot of the file's name.
const EXTENSION = /\.([^./]+)$/;

// The type comes from the file's extension, never from whoever uploaded it:
// a browser can refuse a stylesheet or a script served under another type.
function contentTypeOf(path: string): string {
  const extension = EXTENSION.exec(path)?.[1];
  if (extension === undefined) return UNKNOWN_CONTENT_TYPE;
  return CONTENT_TYPES.get(extension.toLowerCase()) ?? UNKNOWN_CONTENT_TYPE;
}

function fileAt(files: Manifest, path: string): VersionFile | undefined {
  const parsed = parsePrototypeFilePath(path);
  return parsed.ok ? files.get(parsed.value) : undefined;
}

// What a request for one path of a version gets.
export type Served =
  | {
      readonly kind: "file";
      readonly file: VersionFile;
      readonly contentType: string;
    }
  // to is a directory path that ends with a slash, relative to the
  // prototype's root and not encoded for a URL.
  | { readonly kind: "redirect"; readonly to: string };

// requested is the path of the URL, decoded, without its leading slash. A
// directory shows its index.html. A directory asked for without its final
// slash redirects to it with one: served as it is, the relative links of its
// page would resolve one level too high.
export function serve(files: Manifest, requested: string): Served | undefined {
  const path = requested.normalize("NFC");
  const isDirectory = path === "" || path.endsWith("/");
  const target = isDirectory ? `${path}index.html` : path;
  const file = fileAt(files, target);
  if (file !== undefined) {
    return { kind: "file", file, contentType: contentTypeOf(target) };
  }
  if (!isDirectory && fileAt(files, `${path}/index.html`) !== undefined) {
    return { kind: "redirect", to: `${path}/` };
  }
  return undefined;
}
