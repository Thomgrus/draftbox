import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import {
  createServer,
  type RequestListener,
  type ServerResponse,
} from "node:http";
import { AwsClient } from "aws4fetch";
import { describe, expect, inject, onTestFinished, test } from "vitest";
import {
  RemovalOutOfTimeError,
  StorageError,
  StorageUnreachableError,
  s3FileStore,
  UnremovableObjectError,
} from "../../../src/adapters/s3/file-store.ts";
import { parseS3Settings } from "../../../src/adapters/s3/settings.ts";
import type { UploadTarget } from "../../../src/application/ports/upload.ts";
import { LIMITS } from "../../../src/domain/limits.ts";
import {
  contentOf,
  prototypeFileStoreContract,
} from "../../contracts/prototype-file-store.ts";
import { hero } from "../../contracts/store.ts";
import { unwrap } from "../../unwrap.ts";

const storage = inject("storage");
const PATIENCE = 5000;

// A file store on the storage of this run, but for what differs.
function storeAt(
  different: {
    readonly bucket: string;
    readonly endpoint?: string;
    readonly internalEndpoint?: string;
    readonly secretAccessKey?: string;
  },
  patience = PATIENCE,
) {
  const settings = parseS3Settings({ ...storage, ...different });
  return s3FileStore(unwrap(settings), patience);
}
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
    files: storeAt({ bucket }),
    send,
  };
}

// Something that answers requests as answer says, in place of the storage,
// until the test ends, and the file store that asks it.
async function standIn(answer: RequestListener, patience = PATIENCE) {
  const server = createServer(answer);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const close = async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  };
  onTestFinished(close);
  const address = server.address();
  if (address === null || typeof address === "string") {
    throw new Error("no port");
  }
  const endpoint = `http://127.0.0.1:${address.port}`;
  return {
    endpoint,
    close,
    files: storeAt({ endpoint, bucket: "bucket" }, patience),
  };
}

function without(headers: Readonly<Record<string, string>>, name: string) {
  return Object.fromEntries(
    Object.entries(headers).filter(([header]) => header !== name),
  );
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

  test.each([
    ["takes bytes at a target shortly before its time is up", -60_000, true],
    ["refuses bytes at a target whose time is up", 60_000, false],
  ])("%s, counted from the instant given", async (_, late, taken) => {
    const { files } = await open();
    const from = new Date(Date.now() - LIMITS.uploadTime - late);

    const sent = await send(
      await files.uploadTarget(hero.id, page, from),
      PAGE,
    );

    expect(sent).toBe(taken);
    expect(await files.missing(hero.id, [page])).toEqual(taken ? [] : [page]);
  });

  test("sends bytes itself for as long as a target would take them, and no longer", async () => {
    const { files } = await open();
    const sending = (late: number) =>
      files.send(
        hero.id,
        [{ content: page, bytes: PAGE }],
        new Date(Date.now() - LIMITS.uploadTime - late),
      );

    await expect(sending(60_000)).rejects.toEqual(new StorageError(403));
    expect(await files.missing(hero.id, [page])).toEqual([page]);
    await sending(-60_000);
    expect(await files.missing(hero.id, [page])).toEqual([]);
  });

  test("asks the storage at the address that is for the server, whatever it asks, and never at the one for others", async () => {
    const { bucket } = await open();
    const passed: unknown[] = [];
    const outside = await standIn((request, response) => {
      passed.push(request.url);
      response.writeHead(503).end();
    });
    const files = storeAt({
      bucket,
      endpoint: outside.endpoint,
      internalEndpoint: storage.endpoint,
    });
    const now = new Date();

    await files.send(hero.id, [{ content: page, bytes: PAGE }], now);
    const held = await files.missing(hero.id, [page]);
    const read = await new Response(await files.read(hero.id, page)).text();
    await files.remove(hero.id, [page.hash], async () => true);
    const removed = await files.missing(hero.id, [page]);
    await files.send(hero.id, [{ content: page, bytes: PAGE }], now);
    await files.removeAll(hero.id);
    const gone = await files.missing(hero.id, [page]);

    expect(held).toEqual([]);
    expect(read).toBe("<h1>Hero</h1>");
    expect(removed).toEqual([page]);
    expect(gone).toEqual([page]);
    expect(passed).toEqual([]);
  });

  test("makes targets that the storage takes at the address for others, and at no other", async () => {
    const { bucket } = await open();
    // The same storage, by another name: it checks what a signature says
    // of the host against the one it was asked at.
    const outside = new URL(storage.endpoint);
    outside.hostname = "localhost";
    const files = storeAt({
      bucket,
      endpoint: outside.origin,
      internalEndpoint: storage.endpoint,
    });

    const target = await files.uploadTarget(hero.id, page, new Date());
    const elsewhere = target.url.replace(outside.origin, storage.endpoint);

    expect(new URL(target.url).origin).toBe(outside.origin);
    expect(await send({ ...target, url: elsewhere }, PAGE)).toBe(false);
    expect(await files.missing(hero.id, [page])).toEqual([page]);
    expect(await send(target, PAGE)).toBe(true);
    expect(await files.missing(hero.id, [page])).toEqual([]);
  });

  test("removes what was put at the address of a prototype any other way, whatever its name", async () => {
    const { bucket, files } = await open();
    const names = [
      "a b/ç&<é>.txt",
      "deep/er/file",
      "ends with a space ",
      "plus+and%2Bpercent",
    ];
    const addresses = names.map(
      (name) =>
        `${storage.endpoint}/${bucket}/${hero.id}/${name
          .split("/")
          .map(encodeURIComponent)
          .join("/")}`,
    );
    const beside = `${storage.endpoint}/${bucket}/${hero.id}x/file`;
    for (const address of [...addresses, beside]) {
      await root.fetch(address, { method: "PUT", body: "left" });
    }

    await files.removeAll(hero.id);

    const statuses = await Promise.all(
      [...addresses, beside].map(
        async (address) =>
          (await root.fetch(address, { method: "HEAD" })).status,
      ),
    );
    expect(statuses).toEqual([404, 404, 404, 404, 200]);
  });

  test.each([
    ["list", "GET"],
    ["remove", "DELETE"],
  ])(
    "fails with what storage answered when it refuses to %s",
    async (_, refused) => {
      const asked: unknown[] = [];
      const { files } = await standIn((request, response) => {
        asked.push(`${request.method} ${request.url}`);
        if (request.method === refused) {
          response.writeHead(503).end();
          return;
        }
        response
          .writeHead(200)
          .end(
            "<ListBucketResult><EncodingType>url</EncodingType><Contents><Key>k</Key></Contents></ListBucketResult>",
          );
      });

      await expect(files.removeAll(hero.id)).rejects.toEqual(
        new StorageError(503),
      );
      expect(asked[0]).toBe(
        `GET /bucket?list-type=2&prefix=${hero.id}%2F&encoding-type=url`,
      );
    },
  );

  test("fails with what storage answered when it refuses to remove a content", async () => {
    const asked: unknown[] = [];
    const { files } = await standIn((request, response) => {
      asked.push(`${request.method} ${request.url}`);
      response.writeHead(503).end();
    });

    await expect(
      files.remove(hero.id, [page.hash], async () => true),
    ).rejects.toEqual(new StorageError(503));
    expect(asked).toEqual([`DELETE /bucket/${hero.id}/${page.hash}`]);
  });

  test("asks storage to remove nothing once it may send nothing more, and says so", async () => {
    const asked: unknown[] = [];
    const { files } = await standIn((request, response) => {
      asked.push(`${request.method} ${request.url}`);
      response.writeHead(204).end();
    });

    await expect(
      files.remove(hero.id, [page.hash], async () => false),
    ).rejects.toBeInstanceOf(RemovalOutOfTimeError);
    expect(asked).toEqual([]);
  });

  test("asks whether it may send when it comes to each lot of contents, not ahead: nothing is asked of storage past the lot under way", async () => {
    const asked: unknown[] = [];
    const { files } = await standIn((request, response) => {
      asked.push(request.method);
      response.writeHead(204).end();
    });
    // One more than it asks storage about at once.
    const hashes = Array.from(
      { length: 17 },
      (_, index) => contentOf(new TextEncoder().encode(`file ${index}`)).hash,
    );

    // No more, once storage has been asked for anything.
    const removal = files.remove(
      hero.id,
      hashes,
      async () => asked.length === 0,
    );

    await expect(removal).rejects.toBeInstanceOf(RemovalOutOfTimeError);
    expect(asked).toEqual(Array.from({ length: 16 }, () => "DELETE"));
  });

  // A storage that lists these pages one after the other, then nothing,
  // and what it was asked to remove.
  async function listing(
    pages: readonly (readonly string[])[],
    spelling = "<EncodingType>url</EncodingType>",
  ) {
    const left = [...pages];
    const removed: unknown[] = [];
    const { files } = await standIn((request, response) => {
      if (request.method === "DELETE") {
        removed.push(request.url);
        response.writeHead(204).end();
        return;
      }
      const keys = (left.shift() ?? [])
        .map((key) => `<Contents><Key>${key}</Key></Contents>`)
        .join("");
      response
        .writeHead(200)
        .end(`<ListBucketResult>${spelling}${keys}</ListBucketResult>`);
    });
    return { files, removed };
  }

  test("removes nothing from a list whose keys are not spelled as asked", async () => {
    const { files, removed } = await listing([[`${hero.id}/a+b`]], "");

    await expect(files.removeAll(hero.id)).rejects.toThrow(/EncodingType/);
    expect(removed).toEqual([]);
  });

  test("asks for the list again until the storage lists nothing", async () => {
    const { files, removed } = await listing([
      [`${hero.id}/one`, `${hero.id}/two+words%2B`],
      [`${hero.id}/three`],
    ]);

    await files.removeAll(hero.id);

    // The objects of one list are removed in any order.
    expect(removed.slice(0, 2)).toEqual(
      expect.arrayContaining([
        `/bucket/${hero.id}/one`,
        `/bucket/${hero.id}/two%20words%2B`,
      ]),
    );
    expect(removed.slice(2)).toEqual([`/bucket/${hero.id}/three`]);
  });

  test.each([
    ["it was asked to remove and lists again", [["id/kept"], ["id/kept"]], 1],
    ["whose key steps out of its folder", [["id/ok", "id/../other/file"]], 0],
    ["whose key steps out, spelled for a URL", [["id/%2E%2E/file"]], 0],
    ["whose key has a folder named with one dot", [["id/./file"]], 0],
  ])(
    "fails on an object %s, and removes nothing more",
    async (_, pages, done) => {
      const { files, removed } = await listing(pages);

      await expect(files.removeAll(hero.id)).rejects.toBeInstanceOf(
        UnremovableObjectError,
      );
      // A removal asked beside the refusal would reach the storage after it.
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(removed).toHaveLength(done);
    },
  );

  test("removes an object whose key only has dots in a longer name", async () => {
    const { files, removed } = await listing([[`${hero.id}/..x/a.b/...`]]);

    await files.removeAll(hero.id);

    expect(removed).toEqual([`/bucket/${hero.id}/..x/a.b/...`]);
  });

  test("refuses bytes sent without the checksum the target asks for", async () => {
    const { files } = await open();
    const { url, method } = await files.uploadTarget(hero.id, page, new Date());

    const sent = await send({ url, method, headers: {} }, PAGE);

    expect(sent).toBe(false);
    expect(await files.missing(hero.id, [page])).toEqual([page]);
  });

  test("refuses bytes sent with the checksum of other bytes", async () => {
    const { files } = await open();
    const other = new TextEncoder().encode("<h1>Zero</h1>");
    const forged = await files.uploadTarget(
      hero.id,
      contentOf(other),
      new Date(),
    );

    const sent = await send(
      await files.uploadTarget(hero.id, page, new Date()),
      other,
      {
        "x-amz-checksum-sha256": forged.headers["x-amz-checksum-sha256"] ?? "",
      },
    );

    expect(sent).toBe(false);
    expect(await files.missing(hero.id, [page])).toEqual([page]);
  });

  test("refuses to write over a content when the target is sent without its condition", async () => {
    const { files } = await open();
    await send(await files.uploadTarget(hero.id, page, new Date()), PAGE);
    const { url, method, headers } = await files.uploadTarget(
      hero.id,
      page,
      new Date(),
    );

    const sent = await send(
      { url, method, headers: without(headers, "if-none-match") },
      PAGE,
    );

    expect(sent).toBe(false);
  });

  test.each([
    ["with a type of the sender's choice", { "content-type": "text/html" }],
    ["with no type", { "content-type": "" }],
    ["made public by the sender", { "x-amz-acl": "public-read" }],
  ])("refuses bytes sent %s", async (_, changed) => {
    const { files } = await open();

    const sent = await send(
      await files.uploadTarget(hero.id, page, new Date()),
      PAGE,
      changed,
    );

    expect(sent).toBe(false);
    expect(await files.missing(hero.id, [page])).toEqual([page]);
  });

  test("signs a target for a quarter of an hour, with the size and what the browser has to send", async () => {
    const { files } = await open();

    const { url, headers } = await files.uploadTarget(
      hero.id,
      page,
      new Date(),
    );

    const signed = new URL(url).searchParams;
    expect(signed.get("X-Amz-Expires")).toBe("900");
    expect(signed.get("X-Amz-SignedHeaders")).toBe(
      "content-length;content-type;host;if-none-match;x-amz-checksum-sha256",
    );
    expect(Object.keys(headers).sort()).toEqual([
      "content-type",
      "if-none-match",
      "x-amz-checksum-sha256",
    ]);
  });

  test("neither holds nor replaces an object that storage did not check", async () => {
    const { bucket, files } = await open();
    const address = `${storage.endpoint}/${bucket}/${hero.id}/${page.hash}`;
    await root.fetch(address, { method: "PUT", body: PAGE });

    const sent = await send(
      await files.uploadTarget(hero.id, page, new Date()),
      PAGE,
    );

    expect(sent).toBe(false);
    expect(await files.missing(hero.id, [page])).toEqual([page]);
  });

  test("works with an endpoint spelled with a final slash", async () => {
    const { bucket } = await open();
    const files = storeAt({ endpoint: `${storage.endpoint}/`, bucket });

    const sent = await send(
      await files.uploadTarget(hero.id, page, new Date()),
      PAGE,
    );

    expect(sent).toBe(true);
    expect(await files.missing(hero.id, [page])).toEqual([]);
  });

  test.each([
    ["without", "/behind"],
    ["with", "/behind/"],
  ])(
    "asks under the path of an endpoint spelled %s a final slash",
    async (_, path) => {
      const asked: (string | undefined)[] = [];
      const { endpoint } = await standIn((request, response) => {
        asked.push(request.url);
        response.writeHead(404).end();
      });
      const files = storeAt({
        endpoint: `${endpoint}${path}`,
        bucket: "bucket",
      });

      await files.missing(hero.id, [page]);

      expect(asked).toEqual([`/behind/bucket/${hero.id}/${page.hash}`]);
    },
  );

  test("asks a failing storage once, and fails with what it answered", async () => {
    let asked = 0;
    const { files } = await standIn((_, response) => {
      asked++;
      response.writeHead(503).end();
    });

    await expect(files.missing(hero.id, [page])).rejects.toEqual(
      new StorageError(503),
    );
    await expect(files.read(hero.id, page)).rejects.toEqual(
      new StorageError(503),
    );
    expect(asked).toBe(2);
  });

  test("fails with what storage answered without waiting for the end of its answer", async () => {
    const { files } = await standIn((_, response) => {
      response.writeHead(503).write("never done");
    });

    await expect(files.read(hero.id, page)).rejects.toEqual(
      new StorageError(503),
    );
  });

  test("sends a content once to a failing storage, and fails with what it answered", async () => {
    const asked: unknown[] = [];
    const { files } = await standIn((request, response) => {
      asked.push(request.method);
      response.writeHead(503).end();
    });

    await expect(
      files.send(hero.id, [{ content: page, bytes: PAGE }], new Date()),
    ).rejects.toEqual(new StorageError(503));
    expect(asked).toEqual(["PUT"]);
  });

  test("sends a content once to a storage busy with the same one, and leaves it to missing to tell whether it is there", async () => {
    const asked: unknown[] = [];
    const { files } = await standIn((request, response) => {
      asked.push(request.method);
      response.writeHead(request.method === "PUT" ? 409 : 404).end();
    });

    await files.send(hero.id, [{ content: page, bytes: PAGE }], new Date());

    expect(asked).toEqual(["PUT"]);
    expect(await files.missing(hero.id, [page])).toEqual([page]);
  });

  test("asks storage about sixteen contents at once, and no more", async () => {
    const waiting: ServerResponse[] = [];
    let asked = 0;
    let most = 0;
    const { files } = await standIn((_, response) => {
      asked++;
      waiting.push(response);
      most = Math.max(most, waiting.length);
      // Answers a full batch together, a moment later: one request too many
      // would show up in between.
      const unanswered = 40 - (asked - waiting.length);
      if (waiting.length === Math.min(16, unanswered)) {
        setTimeout(() => {
          for (const held of waiting.splice(0)) held.writeHead(404).end();
        }, 100);
      }
    });
    const contents = Array.from({ length: 40 }, (_, index) =>
      contentOf(new TextEncoder().encode(`file ${index}`)),
    );

    const missing = await files.missing(hero.id, contents);

    expect(missing).toEqual(contents);
    expect(asked).toBe(40);
    expect(most).toBe(16);
  });

  test("makes a target without asking storage", async () => {
    const { files, close } = await standIn(() => {});
    await close();

    const { url } = await files.uploadTarget(hero.id, page, new Date());

    expect(new URL(url).pathname).toBe(`/bucket/${hero.id}/${page.hash}`);
  });

  test("fails as unreachable when nothing answers at the endpoint", async () => {
    const { files, close } = await standIn(() => {});
    await close();

    const missing = files.missing(hero.id, [page]);
    await expect(missing).rejects.toBeInstanceOf(StorageUnreachableError);
    await expect(missing).rejects.toMatchObject({
      cause: expect.any(TypeError),
    });
    await expect(files.read(hero.id, page)).rejects.toBeInstanceOf(
      StorageUnreachableError,
    );
  });

  test("fails as unreachable when storage takes longer than its patience to start its answer", async () => {
    const { files } = await standIn(() => {}, 100);

    await expect(files.missing(hero.id, [page])).rejects.toBeInstanceOf(
      StorageUnreachableError,
    );
  });

  test("reads to its end a content that takes longer than its patience to come", async () => {
    const { files } = await standIn((_, response) => {
      response.writeHead(200).write("<h1>");
      setTimeout(() => response.end("Hero</h1>"), 1000);
    }, 500);

    const read = await files.read(hero.id, page);

    expect(await new Response(read).text()).toBe("<h1>Hero</h1>");
  });

  test("learns whether a content is held without fetching its bytes", async () => {
    const { bucket, files } = await open();
    await send(await files.uploadTarget(hero.id, page, new Date()), PAGE);

    await files.missing(hero.id, [page]);

    await expect
      .poll(() => operationsOn(bucket), { timeout: 2000 })
      .toEqual(["s3_CreateBucket", "s3_PutObject", "s3_HeadObject"]);
  });

  test("fails with what storage answered when it refuses the keys", async () => {
    const { bucket } = await open();
    const files = storeAt({ bucket, secretAccessKey: "another-secret" });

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
