import type { Brand } from "../../domain/brand.ts";
import type { Result } from "../../domain/result.ts";

// Where the storage answers: a URL as URLs are spelled, with a path when the
// storage sits behind one.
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

// The keys sign each request and the files travel in it, so only a storage
// on this machine may do without encryption.
function isEndpoint(input: string): input is S3Endpoint {
  if (!URL.canParse(input)) return false;
  const url = new URL(input);
  const spelled = url.href === input || url.href === `${input}/`;
  const safe =
    url.protocol === "https:" ||
    (url.protocol === "http:" && THIS_MACHINE.test(url.hostname));
  return (
    spelled &&
    safe &&
    url.username === "" &&
    url.password === "" &&
    url.search === "" &&
    url.hash === ""
  );
}

function isRegion(input: string): input is S3Region {
  return /^[a-z0-9-]+$/.test(input);
}

function isBucket(input: string): input is S3Bucket {
  return /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(input);
}

// The id travels inside a header, between slashes.
function isAccessKeyId(input: string): input is S3AccessKeyId {
  return /^[A-Za-z0-9_.-]+$/.test(input);
}

// Visible characters a header can carry, so that a secret pasted with a
// stray one is refused here and not at the first request.
function isSecretAccessKey(input: string): input is S3SecretAccessKey {
  return /^[\x21-\x7e]+$/.test(input);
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
