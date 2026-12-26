import { AwsClient } from "aws4fetch";
import { XMLBuilder } from "fast-xml-parser";
import { StorageError, StorageUnreachableError } from "./file-store.ts";
import type { S3Settings } from "./settings.ts";

function bucketOf(settings: S3Settings): string {
  const endpoint = new URL(settings.endpoint);
  const directory = endpoint.pathname.replace(/\/$/, "");
  return `${endpoint.origin}${directory}/${settings.bucket}`;
}

// What every upload target of the file store starts with, and nothing
// else of the storage does: the bucket, as a source of a content security
// policy, where the last slash lets in what is under it. A storage serves
// the buckets of everyone from one host, and a page that may send to the
// host could send to any of them.
export function uploadSource(settings: S3Settings): string {
  return `${bucketOf(settings)}/`;
}

// The headers an upload target has a browser send, which the storage has
// to let a page of another origin send.
const SENT = ["content-type", "if-none-match", "x-amz-checksum-sha256"];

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
  settings: S3Settings,
  patience: number,
): Promise<void> {
  const rules = xml.build({
    CORSConfiguration: {
      CORSRule: {
        AllowedOrigin: origin,
        AllowedMethod: "PUT",
        AllowedHeader: SENT,
        MaxAgeSeconds: REMEMBERED,
      },
    },
  });
  const signer = new AwsClient({
    accessKeyId: settings.accessKeyId,
    secretAccessKey: settings.secretAccessKey,
    region: settings.region,
    service: "s3",
  });
  const sum = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(rules),
  );
  // The storage takes the rules only with a sum of them.
  const signed = await signer.sign(`${bucketOf(settings)}?cors`, {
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
