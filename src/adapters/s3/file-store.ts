import { AwsClient } from "aws4fetch";
import type { PrototypeFileStore } from "../../application/ports/driven.ts";
import type { PrototypeId } from "../../domain/prototype.ts";
import type { ContentHash, VersionFile } from "../../domain/version.ts";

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

// Long enough to send a large file on a slow line, short enough that a
// target found later is of no use.
const UPLOAD_SECONDS = 15 * 60;

// How many contents the storage is asked about at once.
const AT_ONCE = 16;

const CHECKSUM = "x-amz-checksum-sha256";

function checksumOf(hash: ContentHash): string {
  return Uint8Array.fromHex(hash).toBase64();
}

// The answers of ask about each item, in order, with a few asked at once.
async function inBatches<T, A>(
  items: readonly T[],
  ask: (item: T) => Promise<A>,
): Promise<readonly A[]> {
  if (items.length === 0) return [];
  const first = await Promise.all(items.slice(0, AT_ONCE).map(ask));
  return [...first, ...(await inBatches(items.slice(AT_ONCE), ask))];
}

// Keeps each prototype's contents in a bucket of a storage that speaks the S3
// protocol, at the address made of the endpoint, the bucket, the prototype's
// id and the content's hash. The storage has to check the SHA-256 that an
// upload declares, to refuse to write over an object when asked to, and to
// refuse a header of its own that the signature does not cover. An object
// put at such an address any other way is never held, and nothing replaces
// it. patience is how long the storage has to start its answer, in
// milliseconds.
export function s3FileStore(config: {
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly patience: number;
}): PrototypeFileStore {
  // The signer would otherwise ask again, many times, a storage that fails.
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region,
    service: "s3",
    retries: 0,
  });
  const endpoint = new URL(config.endpoint);
  const directory = endpoint.pathname.replace(/\/$/, "");
  // Set as a path, so that no name in it can lead to another host.
  function addressOf(prototypeId: PrototypeId, content: VersionFile) {
    const address = new URL(endpoint);
    address.pathname = `${directory}/${config.bucket}/${prototypeId}/${content.hash}`;
    return address;
  }

  async function ask(
    address: URL,
    request: { method?: string; headers?: Record<string, string> } = {},
  ): Promise<Response> {
    const signed = await client.sign(address, request);
    const patience = new AbortController();
    const timer = setTimeout(() => patience.abort(), config.patience);
    try {
      return await fetch(signed, { signal: patience.signal });
    } catch (cause) {
      throw new StorageUnreachableError(cause);
    } finally {
      // The answer has started: its body may take as long as it needs.
      clearTimeout(timer);
    }
  }

  // Lets go of the connection without waiting for the rest of the answer.
  async function refused(response: Response): Promise<never> {
    await response.body?.cancel();
    throw new StorageError(response.status);
  }

  async function holds(prototypeId: PrototypeId, content: VersionFile) {
    const response = await ask(addressOf(prototypeId, content), {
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
    async uploadTarget(prototypeId, content) {
      const address = addressOf(prototypeId, content);
      address.searchParams.set("X-Amz-Expires", String(UPLOAD_SECONDS));
      // What the browser has to send. The storage checks the bytes against
      // the checksum, and keeps the type with the object: were it left to
      // the sender, the object would say what the sender likes about itself.
      const headers = {
        [CHECKSUM]: checksumOf(content.hash),
        "content-type": "application/octet-stream",
        "if-none-match": "*",
      };
      const signed = await client.sign(address, {
        method: "PUT",
        headers: { ...headers, "content-length": String(content.size) },
        aws: { signQuery: true, allHeaders: true },
      });
      return { url: signed.url, method: "PUT", headers };
    },
    async read(prototypeId, content) {
      const response = await ask(addressOf(prototypeId, content));
      if (!response.ok) return refused(response);
      // The type allows an answer without a body, which holds no byte.
      return response.body ?? new Blob().stream();
    },
  };
}
