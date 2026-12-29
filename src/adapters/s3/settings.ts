import type { Brand } from "../../domain/brand.ts";
import type { Result } from "../../domain/result.ts";

// Where the storage answers: a URL as URLs are spelled, with a path when the
// storage sits behind one. Whether its host exists is left to the first
// request. It has two addresses, which a signature covers and which are not
// the same to everyone: the one that whoever is given an upload target sends
// to, and the one at which this server asks.
type S3PublicEndpoint = Brand<string, "S3PublicEndpoint">;
type S3InternalEndpoint = Brand<string, "S3InternalEndpoint">;
type S3Region = Brand<string, "S3Region">;
// Spelled so that it is one part of a path. Whether the storage has such a
// bucket is another matter.
type S3BucketName = Brand<string, "S3BucketName">;
type S3AccessKeyId = Brand<string, "S3AccessKeyId">;
type S3SecretAccessKey = Brand<string, "S3SecretAccessKey">;

// One bucket of a storage that speaks the S3 protocol, and the keys to it.
export type S3Bucket = {
  readonly region: S3Region;
  readonly bucket: S3BucketName;
  readonly accessKeyId: S3AccessKeyId;
  readonly secretAccessKey: S3SecretAccessKey;
};

// The bucket as whoever is given an upload target reaches it. No request of
// this server takes it.
export type S3PublicBucket = S3Bucket & {
  readonly publicEndpoint: S3PublicEndpoint;
};

// The bucket as this server reaches it. No upload target given to anyone
// else is made from it.
export type S3InternalBucket = S3Bucket & {
  readonly internalEndpoint: S3InternalEndpoint;
};

export type S3Settings = S3PublicBucket & S3InternalBucket;

// By address or by the one name every machine gives itself: other names
// depend on how a machine looks names up.
const THIS_MACHINE = /^(localhost|127\.0\.0\.1|\[::1\])$/;

// Parts that a signature and the request it signs spell the same way.
const PATH = /^(\/[A-Za-z0-9._~-]+)*\/?$/;

// Without encryption, whoever is on the way reads the files, changes what
// the server reads, and can send a signed request again while it is valid,
// though the secret that signs never travels. An installation that names
// such an address says that the network up to it is its own.
function isInternalEndpoint(input: string): input is S3InternalEndpoint {
  if (!URL.canParse(input)) return false;
  const url = new URL(input);
  const spelled = `${url.origin}${url.pathname}`;
  return (
    (spelled === input || spelled === `${input}/`) &&
    PATH.test(url.pathname) &&
    ["https:", "http:"].includes(url.protocol)
  );
}

// Files travel to it over networks that are nobody's own, so only a storage
// on this machine may do without encryption.
function isPublicEndpoint(input: string): input is S3PublicEndpoint {
  if (!isInternalEndpoint(input)) return false;
  const { protocol, hostname } = new URL(input);
  return protocol === "https:" || THIS_MACHINE.test(hostname);
}

function isRegion(input: string): input is S3Region {
  return /^[a-z0-9-]+$/.test(input);
}

function isBucket(input: string): input is S3BucketName {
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
  | "invalid-storage-internal-endpoint"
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
  // The endpoint again, unless the server has a way of its own.
  readonly internalEndpoint?: string | undefined;
  readonly region: string | undefined;
  readonly bucket: string | undefined;
  readonly accessKeyId: string | undefined;
  readonly secretAccessKey: string | undefined;
}): Result<S3Settings, S3SettingsError> {
  const { endpoint, region, bucket, accessKeyId, secretAccessKey } = input;
  if (endpoint === undefined) {
    return { ok: false, error: "missing-storage-endpoint" };
  }
  if (!isPublicEndpoint(endpoint)) {
    return { ok: false, error: "invalid-storage-endpoint" };
  }
  const { internalEndpoint = endpoint } = input;
  if (!isInternalEndpoint(internalEndpoint)) {
    return { ok: false, error: "invalid-storage-internal-endpoint" };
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
    value: {
      publicEndpoint: endpoint,
      internalEndpoint,
      region,
      bucket,
      accessKeyId,
      secretAccessKey,
    },
  };
}
