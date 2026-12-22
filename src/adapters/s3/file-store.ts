import { AwsClient } from "aws4fetch";
import type { PrototypeFileStore } from "../../application/ports/driven.ts";
import type { PrototypeId } from "../../domain/prototype.ts";
import type { ContentHash, VersionFile } from "../../domain/version.ts";

// The storage answered something this adapter has no use for.
export class StorageError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(String(status));
    this.status = status;
  }
}

// Long enough to send a large file on a slow line, short enough that a
// target found later is of no use.
const UPLOAD_SECONDS = 15 * 60;

const CHECKSUM = "x-amz-checksum-sha256";

function checksumOf(hash: ContentHash): string {
  return Buffer.from(hash, "hex").toString("base64");
}

// Keeps each prototype's contents in a bucket of a storage that speaks the S3
// protocol, at the address made of the endpoint, the bucket, the prototype's
// id and the content's hash. The storage has to check the SHA-256 that an
// upload declares, and to refuse to write over an object when asked to.
export function s3FileStore(config: {
  readonly endpoint: string;
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
}): PrototypeFileStore {
  const client = new AwsClient({
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region,
    service: "s3",
  });
  const addressOf = (prototypeId: PrototypeId, content: VersionFile) =>
    new URL(
      `${config.endpoint}/${config.bucket}/${prototypeId}/${content.hash}`,
    );

  async function holds(prototypeId: PrototypeId, content: VersionFile) {
    const response = await client.fetch(addressOf(prototypeId, content), {
      method: "HEAD",
      headers: { "x-amz-checksum-mode": "ENABLED" },
    });
    if (response.status === 404) return false;
    if (!response.ok) throw new StorageError(response.status);
    return (
      response.headers.get(CHECKSUM) === checksumOf(content.hash) &&
      response.headers.get("content-length") === String(content.size)
    );
  }

  return {
    async missing(prototypeId, contents) {
      const held = await Promise.all(
        contents.map((content) => holds(prototypeId, content)),
      );
      return contents.filter((_, index) => held[index] !== true);
    },
    async uploadTarget(prototypeId, content) {
      const address = addressOf(prototypeId, content);
      address.searchParams.set("X-Amz-Expires", String(UPLOAD_SECONDS));
      // The browser has to send these, and the storage checks the bytes
      // against the first. A checksum left in the address instead is not
      // checked by every storage.
      const headers = {
        [CHECKSUM]: checksumOf(content.hash),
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
      const response = await client.fetch(addressOf(prototypeId, content));
      if (!response.ok) throw new StorageError(response.status);
      return response.body ?? new Blob().stream();
    },
  };
}
