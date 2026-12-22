import type { Brand } from "../../domain/brand.ts";
import type { Result } from "../../domain/result.ts";

// Where the storage answers: a URL as URLs are spelled, with a path when the
// storage sits behind one. Whether its host exists is left to the first
// request.
type S3Endpoint = Brand<string, "S3Endpoint">;
type S3Region = Brand<string, "S3Region">;
// Spelled so that it is one part of a path. Whether the storage has such a
// bucket is another matter.
type S3Bucket = Brand<string, "S3Bucket">;
type S3AccessKeyId = Brand<string, "S3AccessKeyId">;
type S3SecretAccessKey = Brand<string, "S3SecretAccessKey">;

// What it takes to reach one bucket of a storage that speaks the S3 protocol.
export type S3Settings = {
  readonly endpoint: S3Endpoint;
  readonly region: S3Region;
  readonly bucket: S3Bucket;
  readonly accessKeyId: S3AccessKeyId;
  readonly secretAccessKey: S3SecretAccessKey;
};

// By address or by the one name every machine gives itself: the server
// reaches the storage, and other names depend on how it looks names up.
const THIS_MACHINE = /^(localhost|127\.0\.0\.1|\[::1\])$/;

// Parts that a signature and the request it signs spell the same way.
const PATH = /^(\/[A-Za-z0-9._~-]+)*\/?$/;

// The keys sign each request and the files travel in it, so only a storage
// on this machine may do without encryption.
function isEndpoint(input: string): input is S3Endpoint {
  if (!URL.canParse(input)) return false;
  const url = new URL(input);
  const spelled = `${url.origin}${url.pathname}`;
  const safe =
    url.protocol === "https:" ||
    (url.protocol === "http:" && THIS_MACHINE.test(url.hostname));
  return (
    (spelled === input || spelled === `${input}/`) &&
    PATH.test(url.pathname) &&
    safe
  );
}

function isRegion(input: string): input is S3Region {
  return /^[a-z0-9-]+$/.test(input);
}

function isBucket(input: string): input is S3Bucket {
  return /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(input);
}

// Keys are visible ASCII. One pasted with a space, a line end or any other
// character would be refused by the storage, so it is refused here and not
// at the first request.
const VISIBLE = /^[\x21-\x7e]+$/;

// The id travels in a header, ended by a slash, in a list set off by commas.
function isAccessKeyId(input: string): input is S3AccessKeyId {
  return VISIBLE.test(input) && !/[/,]/.test(input);
}

function isSecretAccessKey(input: string): input is S3SecretAccessKey {
  return VISIBLE.test(input);
}

export type S3SettingsError =
  | "missing-storage-endpoint"
  | "invalid-storage-endpoint"
  | "missing-storage-region"
  | "invalid-storage-region"
  | "missing-storage-bucket"
  | "invalid-storage-bucket"
  | "missing-storage-access-key-id"
  | "invalid-storage-access-key-id"
  | "missing-storage-secret-access-key"
  | "invalid-storage-secret-access-key";

export function parseS3Settings(input: {
  readonly endpoint: string | undefined;
  readonly region: string | undefined;
  readonly bucket: string | undefined;
  readonly accessKeyId: string | undefined;
  readonly secretAccessKey: string | undefined;
}): Result<S3Settings, S3SettingsError> {
  const { endpoint, region, bucket, accessKeyId, secretAccessKey } = input;
  if (endpoint === undefined) {
    return { ok: false, error: "missing-storage-endpoint" };
  }
  if (!isEndpoint(endpoint)) {
    return { ok: false, error: "invalid-storage-endpoint" };
  }
  if (region === undefined) {
    return { ok: false, error: "missing-storage-region" };
  }
  if (!isRegion(region)) {
    return { ok: false, error: "invalid-storage-region" };
  }
  if (bucket === undefined) {
    return { ok: false, error: "missing-storage-bucket" };
  }
  if (!isBucket(bucket)) {
    return { ok: false, error: "invalid-storage-bucket" };
  }
  if (accessKeyId === undefined) {
    return { ok: false, error: "missing-storage-access-key-id" };
  }
  if (!isAccessKeyId(accessKeyId)) {
    return { ok: false, error: "invalid-storage-access-key-id" };
  }
  if (secretAccessKey === undefined) {
    return { ok: false, error: "missing-storage-secret-access-key" };
  }
  if (!isSecretAccessKey(secretAccessKey)) {
    return { ok: false, error: "invalid-storage-secret-access-key" };
  }
  return {
    ok: true,
    value: { endpoint, region, bucket, accessKeyId, secretAccessKey },
  };
}
