import type { Brand } from "../../domain/brand.ts";
import type { Result } from "../../domain/result.ts";

// Where the storage answers: a URL, with a path when the storage sits behind
// one.
type S3Endpoint = Brand<string, "S3Endpoint">;
type S3Region = Brand<string, "S3Region">;
// A name the S3 protocol takes for a bucket.
type S3Bucket = Brand<string, "S3Bucket">;
type S3Key = Brand<string, "S3Key">;

// What it takes to reach one bucket of a storage that speaks the S3 protocol.
export type S3Settings = {
  readonly endpoint: S3Endpoint;
  readonly region: S3Region;
  readonly bucket: S3Bucket;
  readonly accessKeyId: S3Key;
  readonly secretAccessKey: S3Key;
};

const LOOPBACK = /^(localhost|.+\.localhost|127\.0\.0\.1)$/;

// The keys sign each request and the files travel in it, so only a machine
// that talks to itself may do without encryption.
function isEndpoint(input: string): input is S3Endpoint {
  if (!URL.canParse(input)) return false;
  const url = new URL(input);
  const encrypted =
    url.protocol === "https:" ||
    (url.protocol === "http:" && LOOPBACK.test(url.hostname));
  return (
    encrypted &&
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

function isKey(input: string): input is S3Key {
  return /^\S+$/.test(input);
}

type SettingError<Name extends string> =
  `missing-storage-${Name}` | `invalid-storage-${Name}`;

function setting<Value extends string, Name extends string>(
  name: Name,
  input: string | undefined,
  is: (input: string) => input is Value,
): Result<Value, SettingError<Name>> {
  if (input === undefined) {
    return { ok: false, error: `missing-storage-${name}` };
  }
  return is(input)
    ? { ok: true, value: input }
    : { ok: false, error: `invalid-storage-${name}` };
}

export function parseS3Settings(input: {
  readonly endpoint: string | undefined;
  readonly region: string | undefined;
  readonly bucket: string | undefined;
  readonly accessKeyId: string | undefined;
  readonly secretAccessKey: string | undefined;
}): Result<
  S3Settings,
  SettingError<
    "endpoint" | "region" | "bucket" | "access-key-id" | "secret-access-key"
  >
> {
  const endpoint = setting("endpoint", input.endpoint, isEndpoint);
  if (!endpoint.ok) return endpoint;
  const region = setting("region", input.region, isRegion);
  if (!region.ok) return region;
  const bucket = setting("bucket", input.bucket, isBucket);
  if (!bucket.ok) return bucket;
  const accessKeyId = setting("access-key-id", input.accessKeyId, isKey);
  if (!accessKeyId.ok) return accessKeyId;
  const secretAccessKey = setting(
    "secret-access-key",
    input.secretAccessKey,
    isKey,
  );
  if (!secretAccessKey.ok) return secretAccessKey;
  return {
    ok: true,
    value: {
      endpoint: endpoint.value,
      region: region.value,
      bucket: bucket.value,
      accessKeyId: accessKeyId.value,
      secretAccessKey: secretAccessKey.value,
    },
  };
}
