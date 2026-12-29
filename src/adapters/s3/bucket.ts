import { AwsClient } from "aws4fetch";
import type { S3Bucket, S3InternalBucket, S3PublicBucket } from "./settings.ts";

// The address of the bucket under one of the endpoints of its storage,
// without a final slash.
export function bucketUnder(
  endpoint:
    | S3PublicBucket["publicEndpoint"]
    | S3InternalBucket["internalEndpoint"],
  bucket: S3Bucket["bucket"],
): string {
  return `${endpoint.replace(/\/$/, "")}/${bucket}`;
}

// Only signs. Its own fetch asks a failing storage again, many times.
export function signerOf(bucket: S3Bucket): AwsClient {
  return new AwsClient({
    accessKeyId: bucket.accessKeyId,
    secretAccessKey: bucket.secretAccessKey,
    region: bucket.region,
    service: "s3",
  });
}
