import type { ClientId } from "./agent.ts";
import type { Brand } from "./brand.ts";
import { LIMITS } from "./limits.ts";
import {
  type PrototypeFilePath,
  type PrototypeId,
  parsePrototypeFilePath,
} from "./prototype.ts";
import type { Result } from "./result.ts";

// The SHA-256 of a file's content, in lowercase hexadecimal.
export type ContentHash = Brand<string, "ContentHash">;

const CONTENT_HASH_FORMAT = /^[0-9a-f]{64}$/;

function isContentHash(input: string): input is ContentHash {
  return CONTENT_HASH_FORMAT.test(input);
}

export function parseContentHash(
  input: string,
): Result<ContentHash, "invalid-content-hash"> {
  return isContentHash(input)
    ? { ok: true, value: input }
    : { ok: false, error: "invalid-content-hash" };
}

// A number of bytes.
type FileSize = Brand<number, "FileSize">;

function isFileSize(input: number): input is FileSize {
  return Number.isSafeInteger(input) && input >= 0;
}

// One file's content: what it is and how many bytes it takes.
export type VersionFile = {
  readonly hash: ContentHash;
  readonly size: FileSize;
};

// The files of one version, by path. It has an entry page, so a version can
// always be opened.
export type Manifest = Brand<
  ReadonlyMap<PrototypeFilePath, VersionFile>,
  "Manifest"
>;

// One published state of a prototype's site. It never changes.
export type PrototypeVersion = {
  readonly prototypeId: PrototypeId;
  // 1 for the prototype's first version, then 2, and so on.
  readonly number: number;
  readonly files: Manifest;
  readonly createdAt: Date;
  // The client of the agent that published it for the owner of its space,
  // undefined when the owner published it themselves.
  readonly client: ClientId | undefined;
};

// What a list of versions tells of one: how many files it has and how
// many bytes they take together, not which.
export type VersionSummary = {
  readonly number: number;
  readonly createdAt: Date;
  readonly files: number;
  readonly size: number;
  readonly client: ClientId | undefined;
};

// Which version a prototype shows, and since when.
export type LatestVersion = Pick<VersionSummary, "number" | "createdAt"> & {
  // Whether there is a picture of that very version. One of an older version
  // is none: it shows what is not there any more.
  readonly pictured: boolean;
};

// What was published last first. What never was comes after, and keeps the
// order it was given in, as do those published at one instant.
export function lastPublishedFirst<Item>(
  items: readonly Item[],
  published: (item: Item) => Date | undefined,
): readonly Item[] {
  // Nothing was published at the first instant of a clock.
  const at = (item: Item) => published(item)?.getTime() ?? 0;
  return items.toSorted((a, b) => at(b) - at(a));
}

const ENTRY_PAGE = "index.html";

function hasEntryPage(
  files: ReadonlyMap<PrototypeFilePath, VersionFile>,
): files is Manifest {
  const byPath: ReadonlyMap<string, VersionFile> = files;
  return byPath.has(ENTRY_PAGE);
}

type ManifestEntry = {
  readonly path: string;
  readonly hash: string;
  readonly size: number;
};

type ManifestShapeError =
  | "invalid-prototype-file-path"
  | "invalid-content-hash"
  | "invalid-file-size"
  | "duplicate-file-path"
  | "missing-entry-page";

// What makes entries a manifest at all, whatever the limits are. Reads back
// the files of a stored version, which the limits no longer apply to.
export function manifestOf(
  entries: readonly ManifestEntry[],
): Result<Manifest, ManifestShapeError> {
  const files = new Map<PrototypeFilePath, VersionFile>();
  for (const entry of entries) {
    const path = parsePrototypeFilePath(entry.path);
    if (!path.ok) return path;
    const hash = parseContentHash(entry.hash);
    if (!hash.ok) return hash;
    if (!isFileSize(entry.size)) {
      return { ok: false, error: "invalid-file-size" };
    }
    if (files.has(path.value)) {
      return { ok: false, error: "duplicate-file-path" };
    }
    files.set(path.value, { hash: hash.value, size: entry.size });
  }
  return hasEntryPage(files)
    ? { ok: true, value: files }
    : { ok: false, error: "missing-entry-page" };
}

export type ManifestError =
  | ManifestShapeError
  | "too-many-files"
  | "file-too-large"
  | "version-too-large";

// A manifest that comes in for a new version. The limits apply to it only: a
// version published under higher limits stays valid.
export function parseManifest(
  entries: readonly ManifestEntry[],
): Result<Manifest, ManifestError> {
  if (entries.length > LIMITS.filesPerVersion) {
    return { ok: false, error: "too-many-files" };
  }
  const manifest = manifestOf(entries);
  if (!manifest.ok) return manifest;
  let versionSize = 0;
  for (const { size } of manifest.value.values()) {
    if (size > LIMITS.fileSize) {
      return { ok: false, error: "file-too-large" };
    }
    versionSize += size;
  }
  if (versionSize > LIMITS.versionSize) {
    return { ok: false, error: "version-too-large" };
  }
  return manifest;
}

// The contents a version needs, each once even when several paths share it.
// The same hash declared with two sizes makes two contents: at most one of
// them can ever be held.
export function contentsOf(manifest: Manifest): readonly VersionFile[] {
  const contents = new Map<string, VersionFile>();
  for (const file of manifest.values()) {
    contents.set(`${file.hash}/${file.size}`, file);
  }
  return [...contents.values()];
}

function sameFiles(one: Manifest, other: Manifest): boolean {
  return (
    one.size === other.size &&
    [...one].every(([path, file]) => {
      const counterpart = other.get(path);
      return (
        counterpart !== undefined &&
        counterpart.hash === file.hash &&
        counterpart.size === file.size
      );
    })
  );
}

// The version a publication of files leads to. Publishing the files the
// latest version already has leads to that version, so a publication that is
// sent twice makes one version.
export function versionAfter(
  latest: PrototypeVersion | undefined,
  publication: {
    readonly prototypeId: PrototypeId;
    readonly files: Manifest;
    readonly createdAt: Date;
    readonly client: ClientId | undefined;
  },
): PrototypeVersion {
  if (latest !== undefined && sameFiles(latest.files, publication.files)) {
    return latest;
  }
  return { ...publication, number: (latest?.number ?? 0) + 1 };
}
