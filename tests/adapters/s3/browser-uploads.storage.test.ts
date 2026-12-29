import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { AwsClient } from "aws4fetch";
import { describe, expect, inject, onTestFinished, test } from "vitest";
import {
  allowUploadsFrom,
  uploadSource,
} from "../../../src/adapters/s3/browser-uploads.ts";
import {
  StorageError,
  StorageUnreachableError,
  s3FileStore,
} from "../../../src/adapters/s3/file-store.ts";
import { parseS3Settings } from "../../../src/adapters/s3/settings.ts";
import { contentOf } from "../../contracts/prototype-file-store.ts";
import { hero } from "../../contracts/store.ts";
import { unwrap } from "../../unwrap.ts";

const storage = inject("storage");
const PATIENCE = 5000;
const APP = "https://draftbox.example";
const PAGE = new TextEncoder().encode("<h1>Hero</h1>");
const root = new AwsClient({ ...storage, service: "s3" });

const settingsOf = (different: Record<string, string>) =>
  unwrap(parseS3Settings({ ...storage, bucket: "bucket", ...different }));

// A bucket of its own for each test, and an upload target in it.
async function open() {
  const settings = settingsOf({ bucket: `draftbox-${randomUUID()}` });
  const made = await root.fetch(`${storage.endpoint}/${settings.bucket}`, {
    method: "PUT",
  });
  if (!made.ok) throw new Error(`bucket not made: ${made.status}`);
  const target = await s3FileStore(settings, PATIENCE).uploadTarget(
    hero.id,
    contentOf(PAGE),
    new Date(),
  );
  return { settings, target };
}

// What the storage answers a browser that asks, before it sends, whether
// a page of origin may send to address with method and these headers:
// whether it may, and what the storage lets it do.
async function asked(
  address: string,
  origin: string,
  method: string,
  headers: readonly string[],
) {
  const answer = await fetch(address, {
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": method,
      "access-control-request-headers": headers.join(","),
    },
  });
  await answer.body?.cancel();
  const said = (name: string) => answer.headers.get(`access-control-${name}`);
  return {
    allowed: answer.ok,
    origin: said("allow-origin"),
    methods: said("allow-methods"),
    // In the order of the storage's choosing.
    headers: said("allow-headers")?.split(", ").toSorted() ?? null,
    remembered: said("max-age"),
  };
}

const REFUSED = {
  allowed: false,
  origin: null,
  methods: null,
  headers: null,
  remembered: null,
};

describe("letting a browser send to the upload targets", () => {
  test("lets no page send until it is asked for", async () => {
    const { target } = await open();

    const before = await asked(
      target.url,
      APP,
      target.method,
      Object.keys(target.headers),
    );

    expect(before).toEqual(REFUSED);
  });

  test("lets the pages of the origin send to an upload target, with the method and the headers of the target, and remembers it for an hour", async () => {
    const { settings, target } = await open();

    await allowUploadsFrom(APP, settings, PATIENCE);

    const sent = Object.keys(target.headers);
    expect(await asked(target.url, APP, target.method, sent)).toEqual({
      allowed: true,
      origin: APP,
      methods: "PUT",
      headers: ["content-type", "if-none-match", "x-amz-checksum-sha256"],
      remembered: "3600",
    });
    // The content then goes in as it does from anywhere.
    const put = await fetch(target.url, {
      method: target.method,
      headers: { ...target.headers, origin: APP },
      body: PAGE,
    });
    expect(put.status).toBe(200);
    expect(put.headers.get("access-control-allow-origin")).toBe(APP);
  });

  test("asks the storage at the address that is for the server", async () => {
    const { settings, target } = await open();
    const away = settingsOf({
      bucket: settings.bucket,
      endpoint: "http://127.0.0.1:1",
      internalEndpoint: storage.endpoint,
    });

    await allowUploadsFrom(APP, away, PATIENCE);

    const sent = Object.keys(target.headers);
    expect(await asked(target.url, APP, "PUT", sent)).toMatchObject({
      allowed: true,
    });
  });

  test("lets no other origin send, nor the origin do anything else: another method, or a header no target has", async () => {
    const { settings, target } = await open();
    const sent = Object.keys(target.headers);

    await allowUploadsFrom(APP, settings, PATIENCE);

    const refused = [
      await asked(target.url, "https://elsewhere.example", "PUT", sent),
      await asked(target.url, `${APP}.elsewhere.example`, "PUT", sent),
      await asked(target.url, "http://draftbox.example", "PUT", sent),
      await asked(target.url, APP, "GET", []),
      await asked(target.url, APP, "DELETE", []),
      await asked(target.url, APP, "POST", sent),
      await asked(target.url, APP, "PUT", [...sent, "x-amz-acl"]),
      await asked(target.url, APP, "PUT", ["x-amz-meta-anything"]),
    ];

    expect(refused).toEqual(refused.map(() => REFUSED));
  });

  test("replaces what the bucket let other origins do", async () => {
    const { settings, target } = await open();
    const sent = Object.keys(target.headers);

    await allowUploadsFrom("https://before.example", settings, PATIENCE);
    await allowUploadsFrom(APP, settings, PATIENCE);

    expect(
      await asked(target.url, "https://before.example", "PUT", sent),
    ).toEqual(REFUSED);
    expect(await asked(target.url, APP, "PUT", sent)).toMatchObject({
      allowed: true,
    });
  });

  test("fails with the status of a storage that refuses: a bucket that is not there, keys that are not its own", async () => {
    const nowhere = settingsOf({ bucket: `draftbox-${randomUUID()}` });
    const { settings } = await open();
    const stranger = settingsOf({
      bucket: settings.bucket,
      secretAccessKey: "another-secret",
    });

    await expect(allowUploadsFrom(APP, nowhere, PATIENCE)).rejects.toEqual(
      new StorageError(404),
    );
    await expect(allowUploadsFrom(APP, stranger, PATIENCE)).rejects.toEqual(
      new StorageError(403),
    );
  });

  test("fails as unreachable when nothing answers, or not within its patience", async () => {
    const server = createServer(() => {});
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    onTestFinished(() => {
      server.closeAllConnections();
      server.close();
    });
    const address = server.address();
    if (address === null || typeof address === "string") {
      throw new Error("no port");
    }
    const silent = settingsOf({ endpoint: `http://127.0.0.1:${address.port}` });
    const gone = settingsOf({ endpoint: "http://127.0.0.1:1" });

    const started = Date.now();
    await expect(allowUploadsFrom(APP, silent, 200)).rejects.toBeInstanceOf(
      StorageUnreachableError,
    );
    expect(Date.now() - started).toBeLessThan(PATIENCE);
    await expect(allowUploadsFrom(APP, gone, PATIENCE)).rejects.toBeInstanceOf(
      StorageUnreachableError,
    );
  });
});

describe("the source of the upload targets", () => {
  test.each([
    ["https://storage.example", "https://storage.example/bucket/"],
    ["https://storage.example/", "https://storage.example/bucket/"],
    ["https://storage.example/s3", "https://storage.example/s3/bucket/"],
    ["https://storage.example/a/b/", "https://storage.example/a/b/bucket/"],
    ["https://storage.example:9000", "https://storage.example:9000/bucket/"],
  ])(
    "of a storage at %s is its bucket, and what is under it: %s",
    async (endpoint, source) => {
      const settings = settingsOf({
        endpoint,
        internalEndpoint: "http://storage:7070",
      });
      const elsewhere = settingsOf({ endpoint, bucket: "bucket-of-another" });
      const files = s3FileStore(settings, PATIENCE);
      const others = s3FileStore(elsewhere, PATIENCE);

      const target = await files.uploadTarget(
        hero.id,
        contentOf(PAGE),
        new Date(),
      );
      const other = await others.uploadTarget(
        hero.id,
        contentOf(PAGE),
        new Date(),
      );

      expect(uploadSource(settings)).toBe(source);
      expect(target.url.startsWith(source)).toBe(true);
      expect(other.url.startsWith(source)).toBe(false);
    },
  );
});
