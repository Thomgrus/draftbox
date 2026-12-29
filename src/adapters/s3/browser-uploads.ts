import { XMLBuilder } from "fast-xml-parser";
import { bucketUnder, signerOf } from "./bucket.ts";
import {
  StorageError,
  StorageUnreachableError,
  UPLOAD_HEADERS,
} from "./file-store.ts";
import type { S3InternalBucket, S3PublicBucket } from "./settings.ts";

// What every upload target of the file store starts with, and nothing
// else of the storage does: the bucket, as a source of a content security
// policy, where the last slash lets in what is under it. A storage serves
// the buckets of everyone from one host, and a page that may send to the
// host could send to any of them.
export function uploadSource(settings: S3PublicBucket): string {
  return `${bucketUnder(settings.publicEndpoint, settings.bucket)}/`;
}

// How long a browser may go without asking the storage again whether it
// lets a page send, in seconds.
const REMEMBERED = 3600;

const xml = new XMLBuilder();

// Has the bucket let the pages at origin, and no other, send contents to
// its upload targets from a browser: PUT alone, with the headers of a
// target alone. It replaces whatever the bucket let other origins do. A
// page reads nothing of what the storage answers but whether it took the
// content. patience is how long the storage has to answer, in
// milliseconds.
export async function allowUploadsFrom(
  origin: string,
  settings: S3InternalBucket,
  patience: number,
): Promise<void> {
  const rules = xml.build({
    CORSConfiguration: {
      CORSRule: {
        AllowedOrigin: origin,
        AllowedMethod: "PUT",
        // What a target has a browser send, and no other header.
        AllowedHeader: UPLOAD_HEADERS,
        MaxAgeSeconds: REMEMBERED,
      },
    },
  });
  const bucket = bucketUnder(settings.internalEndpoint, settings.bucket);
  const sum = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(rules),
  );
  // The storage takes the rules only with a sum of them.
  const signed = await signerOf(settings).sign(`${bucket}?cors`, {
    method: "PUT",
    headers: { "x-amz-checksum-sha256": new Uint8Array(sum).toBase64() },
    body: rules,
  });
  const answer = await fetch(signed, {
    signal: AbortSignal.timeout(patience),
  }).catch((cause: unknown) => {
    throw new StorageUnreachableError(cause);
  });
  // Read to its end, which lets go of the connection: it says nothing
  // more than the status does.
  await answer.arrayBuffer();
  if (!answer.ok) throw new StorageError(answer.status);
}
