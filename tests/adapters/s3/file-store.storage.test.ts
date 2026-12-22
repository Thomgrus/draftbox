import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { AwsClient } from "aws4fetch";
import { describe, expect, inject, test } from "vitest";
import {
  StorageError,
  s3FileStore,
} from "../../../src/adapters/s3/file-store.ts";
import type { UploadTarget } from "../../../src/application/ports/driven.ts";
import {
  contentOf,
  prototypeFileStoreContract,
} from "../../contracts/prototype-file-store.ts";
import { hero } from "../../contracts/store.ts";

const storage = inject("storage");
const root = new AwsClient({ ...storage, service: "s3" });

async function send(
  { url, method, headers }: UploadTarget,
  bytes: Uint8Array,
  changed: Record<string, string> = {},
) {
  const response = await fetch(url, {
    method,
    headers: { ...headers, ...changed },
    body: new Uint8Array(bytes),
  });
  return response.ok;
}

// A bucket of its own for each test, so that none sees what another sent.
async function open() {
  const bucket = `draftbox-${randomUUID()}`;
  const made = await root.fetch(`${storage.endpoint}/${bucket}`, {
    method: "PUT",
  });
  if (!made.ok) throw new Error(`bucket not made: ${made.status}`);
  return {
    bucket,
    files: s3FileStore({ ...storage, bucket }),
    send,
  };
}

// What the storage was asked to do on a bucket, in order.
async function operationsOn(bucket: string): Promise<readonly string[]> {
  const log = await readFile(inject("storageLog"), "utf8");
  return log
    .split("\n")
    .filter((line) => line.includes(` ${bucket} [`))
    .flatMap((line) => line.match(/s3_\w+/) ?? []);
}

const PAGE = new TextEncoder().encode("<h1>Hero</h1>");
const page = contentOf(PAGE);

describe("S3 file store", () => {
  prototypeFileStoreContract(open);

  test("refuses bytes sent without the checksum the target asks for", async () => {
    const { files } = await open();
    const { url, method } = await files.uploadTarget(hero.id, page);

    const sent = await send({ url, method, headers: {} }, PAGE);

    expect(sent).toBe(false);
    expect(await files.missing(hero.id, [page])).toEqual([page]);
  });

  test("refuses bytes sent with the checksum of other bytes", async () => {
    const { files } = await open();
    const other = new TextEncoder().encode("<h1>Zero</h1>");
    const forged = await files.uploadTarget(hero.id, contentOf(other));

    const sent = await send(await files.uploadTarget(hero.id, page), other, {
      "x-amz-checksum-sha256": forged.headers["x-amz-checksum-sha256"] ?? "",
    });

    expect(sent).toBe(false);
    expect(await files.missing(hero.id, [page])).toEqual([page]);
  });

  test("refuses to write over a content when the target is sent without its condition", async () => {
    const { files } = await open();
    await send(await files.uploadTarget(hero.id, page), PAGE);
    const { url, method, headers } = await files.uploadTarget(hero.id, page);

    const sent = await send(
      {
        url,
        method,
        headers: {
          "x-amz-checksum-sha256": headers["x-amz-checksum-sha256"] ?? "",
        },
      },
      PAGE,
    );

    expect(sent).toBe(false);
  });

  test("gives a target that works for a quarter of an hour", async () => {
    const { files } = await open();

    const { url } = await files.uploadTarget(hero.id, page);

    expect(new URL(url).searchParams.get("X-Amz-Expires")).toBe("900");
  });

  test("does not count as held an object that storage did not check", async () => {
    const { bucket, files } = await open();
    const address = `${storage.endpoint}/${bucket}/${hero.id}/${page.hash}`;
    await root.fetch(address, { method: "PUT", body: PAGE });

    expect(await files.missing(hero.id, [page])).toEqual([page]);
  });

  test("learns whether a content is held without fetching its bytes", async () => {
    const { bucket, files } = await open();
    await send(await files.uploadTarget(hero.id, page), PAGE);

    await files.missing(hero.id, [page]);

    await expect
      .poll(() => operationsOn(bucket))
      .toEqual(["s3_CreateBucket", "s3_PutObject", "s3_HeadObject"]);
  });

  test("fails with what storage answered when it refuses the keys", async () => {
    const { bucket } = await open();
    const files = s3FileStore({
      ...storage,
      bucket,
      secretAccessKey: "another-secret",
    });

    await expect(files.missing(hero.id, [page])).rejects.toEqual(
      new StorageError(403),
    );
    await expect(files.read(hero.id, page)).rejects.toEqual(
      new StorageError(403),
    );
  });

  test("fails to read a content the prototype does not hold", async () => {
    const { files } = await open();

    const read = files.read(hero.id, page);

    await expect(read).rejects.toBeInstanceOf(StorageError);
    await expect(read).rejects.toMatchObject({ status: 404 });
  });
});
