import type { AwsClient } from "aws4fetch";
import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import type { PrototypeFileStore } from "../../application/ports/driven.ts";
import type { UploadTarget } from "../../application/ports/upload.ts";
import { LIMITS } from "../../domain/limits.ts";
import type { PrototypeId } from "../../domain/prototype.ts";
import type { ContentHash, VersionFile } from "../../domain/version.ts";
import { bucketUnder, signerOf } from "./bucket.ts";
import type {
  S3InternalBucket,
  S3PublicBucket,
  S3Settings,
} from "./settings.ts";

// The storage answered with a status this adapter has no use for.
export class StorageError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(String(status));
    this.status = status;
  }
}

// The storage gave no answer: it could not be reached, or took too long.
export class StorageUnreachableError extends Error {
  constructor(cause: unknown) {
    super(undefined, { cause });
  }
}

// How many contents the storage is asked about at once.
const AT_ONCE = 16;

const CHECKSUM = "x-amz-checksum-sha256";

// The headers an upload target has its sender send.
export const UPLOAD_HEADERS = [
  CHECKSUM,
  "content-type",
  "if-none-match",
] as const;

function checksumOf(hash: ContentHash): string {
  return Uint8Array.fromHex(hash).toBase64();
}

// What the storage lists of a bucket, as far as this adapter reads it: a
// list whose keys are not spelled as asked is not read at all.
const Listing = z.object({
  ListBucketResult: z.object({
    EncodingType: z.literal("url"),
    Contents: z.array(z.object({ Key: z.string() })).default([]),
  }),
});

// A list of one object is a list.
const xml = new XMLParser({ isArray: (name) => name === "Contents" });

// The storage lists an object that this adapter cannot ask it to remove,
// or that it was asked to remove and still lists.
export class UnremovableObjectError extends Error {}

// A removal was not to ask the storage for anything more, with contents
// still to remove.
export class RemovalOutOfTimeError extends Error {}

// A URL reads these segments as steps to another folder, however they are
// spelled, so no address can name an object whose key has one.
const DOT_SEGMENT = /^\.{1,2}$/;

// The answers of ask about each item, in order, with a few asked at once.
async function inBatches<T, A>(
  items: readonly T[],
  ask: (item: T) => Promise<A>,
): Promise<readonly A[]> {
  if (items.length === 0) return [];
  const first = await Promise.all(items.slice(0, AT_ONCE).map(ask));
  return [...first, ...(await inBatches(items.slice(AT_ONCE), ask))];
}

// Where a content goes in the bucket at this address.
function addressIn(
  bucket: string,
  prototypeId: PrototypeId,
  hash: ContentHash,
) {
  return new URL(`${bucket}/${prototypeId}/${hash}`);
}

// A target for a content in the bucket at this address. The signature covers
// the host: it works for whoever reaches the storage there, and no other way.
async function targetIn(
  bucket: string,
  signer: AwsClient,
  prototypeId: PrototypeId,
  content: VersionFile,
  from: Date,
): Promise<UploadTarget> {
  const address = addressIn(bucket, prototypeId, content.hash);
  // The protocol counts in seconds.
  address.searchParams.set("X-Amz-Expires", String(LIMITS.uploadTime / 1000));
  // What the sender has to send. The storage checks the bytes against the
  // checksum, and keeps the type with the object: were it left to the
  // sender, the object would say what the sender likes about itself.
  const headers = {
    [CHECKSUM]: checksumOf(content.hash),
    "content-type": "application/octet-stream",
    "if-none-match": "*",
  } satisfies Record<(typeof UPLOAD_HEADERS)[number], string>;
  const signed = await signer.sign(address, {
    method: "PUT",
    headers: { ...headers, "content-length": String(content.size) },
    aws: {
      signQuery: true,
      allHeaders: true,
      // The protocol writes an instant as 20260301T083000Z.
      datetime: from.toISOString().replace(/[-:]|\.\d+/g, ""),
    },
  });
  return { url: signed.url, method: "PUT", headers };
}

// Keeps each prototype's contents in a bucket of a storage that speaks the S3
// protocol, at the address made of the endpoint, the bucket, the prototype's
// id and the content's hash. The storage has to check the SHA-256 that an
// upload declares, to refuse to write over an object when asked to, and to
// refuse a header of its own that the signature does not cover. An object
// put at such an address any other way is never held, and nothing replaces
// it. patience is how long the storage has to start its answer, in
// milliseconds.
export function s3FileStore(
  settings: S3Settings,
  patience: number,
): PrototypeFileStore {
  return { ...askedStore(settings, patience), ...targetStore(settings) };
}

// All that is made for others to ask the storage with, which is handed no
// address but the one that is for them.
function targetStore(
  settings: S3PublicBucket,
): Pick<PrototypeFileStore, "uploadTarget"> {
  const signer = signerOf(settings);
  const bucket = bucketUnder(settings.publicEndpoint, settings.bucket);
  return {
    uploadTarget: (prototypeId, content, from) =>
      targetIn(bucket, signer, prototypeId, content, from),
  };
}

// All that asks the storage, which is handed no address but the one that is
// for this server.
function askedStore(
  settings: S3InternalBucket,
  patience: number,
): Omit<PrototypeFileStore, "uploadTarget"> {
  const signer = signerOf(settings);
  const bucket = bucketUnder(settings.internalEndpoint, settings.bucket);

  async function patiently(
    request: Request | string,
    init: RequestInit = {},
  ): Promise<Response> {
    const waiting = new AbortController();
    const timer = setTimeout(() => waiting.abort(), patience);
    try {
      return await fetch(request, { ...init, signal: waiting.signal });
    } catch (cause) {
      throw new StorageUnreachableError(cause);
    } finally {
      // The answer has started: its body may take as long as it needs.
      clearTimeout(timer);
    }
  }

  async function ask(
    address: URL,
    request: { method?: string; headers?: Record<string, string> } = {},
  ): Promise<Response> {
    return patiently(await signer.sign(address, request));
  }

  // Lets go of the connection without waiting for the rest of the answer.
  async function refused(response: Response): Promise<never> {
    await response.body?.cancel();
    throw new StorageError(response.status);
  }

  // The storage says yes for an object it does not have.
  async function discard(object: URL): Promise<void> {
    const answer = await ask(object, { method: "DELETE" });
    if (!answer.ok) await refused(answer);
    await answer.body?.cancel();
  }

  async function holds(prototypeId: PrototypeId, content: VersionFile) {
    const response = await ask(addressIn(bucket, prototypeId, content.hash), {
      method: "HEAD",
      headers: { "x-amz-checksum-mode": "ENABLED" },
    });
    if (response.status === 404) return false;
    if (!response.ok) return refused(response);
    return (
      response.headers.get(CHECKSUM) === checksumOf(content.hash) &&
      response.headers.get("content-length") === String(content.size)
    );
  }

  return {
    async missing(prototypeId, contents) {
      const missing = await inBatches(contents, async (content) =>
        (await holds(prototypeId, content)) ? [] : [content],
      );
      return missing.flat();
    },
    async send(prototypeId, uploads, from) {
      await inBatches(uploads, async ({ content, bytes }) => {
        const { url, method, headers } = await targetIn(
          bucket,
          signer,
          prototypeId,
          content,
          from,
        );
        const answer = await patiently(url, { method, headers, body: bytes });
        // 412: a content is there already, which the storage keeps. 409: it
        // was being sent or removed by another request.
        if (!answer.ok && ![409, 412].includes(answer.status)) {
          await refused(answer);
        }
        // Read to its end, which lets go of the connection.
        await answer.arrayBuffer();
      });
    },
    async removeAll(prototypeId) {
      const listing = new URL(bucket);
      listing.searchParams.set("list-type", "2");
      listing.searchParams.set("prefix", `${prototypeId}/`);
      // Keys come spelled as a form spells them, whatever their characters:
      // none is lost to the reading of the list, were it a space at the end.
      listing.searchParams.set("encoding-type", "url");
      // The storage lists so many at a time: asked again until it lists
      // none, it has none left.
      let removed: ReadonlySet<string> = new Set();
      for (;;) {
        const listed = await ask(listing);
        if (!listed.ok) return refused(listed);
        const { Contents } = Listing.parse(
          xml.parse(await listed.text()),
        ).ListBucketResult;
        if (Contents.length === 0) return;
        const keys = Contents.map(({ Key }) => Key);
        // Every address is made before any is asked: a list with an object
        // that cannot be removed has none of its objects removed.
        const objects = keys.map((key) => {
          // The list spells a space as a plus sign, as a form does.
          const segments = key
            .split("/")
            .map((segment) => decodeURIComponent(segment.replaceAll("+", " ")));
          if (removed.has(key) || segments.some((s) => DOT_SEGMENT.test(s))) {
            throw new UnremovableObjectError(key);
          }
          return new URL(
            `${bucket}/${segments.map(encodeURIComponent).join("/")}`,
          );
        });
        await inBatches(objects, discard);
        removed = new Set(keys);
      }
    },
    async remove(prototypeId, hashes, maySend) {
      for (let done = 0; done < hashes.length; done += AT_ONCE) {
        if (!(await maySend())) throw new RemovalOutOfTimeError();
        await Promise.all(
          hashes
            .slice(done, done + AT_ONCE)
            .map((hash) => discard(addressIn(bucket, prototypeId, hash))),
        );
      }
    },
    async read(prototypeId, content) {
      const response = await ask(addressIn(bucket, prototypeId, content.hash));
      if (!response.ok) return refused(response);
      // The type allows an answer without a body, which holds no byte.
      return response.body ?? new Blob().stream();
    },
  };
}
