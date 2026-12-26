import { spawn } from "node:child_process";
import { once } from "node:events";
import { describe, expect, test } from "vitest";
import { freePort } from "../run-resources.ts";
import { APP, environment, recordsOf, UNHANDLED } from "./installation.ts";

// What an installation sets for the command: where its pages are and
// where the files go, and nothing of its database or of who signs
// people in.
async function needed() {
  const all = await environment("https://unused.example");
  return Object.fromEntries(
    Object.entries(all).filter(
      ([name]) => name === "DRAFTBOX_ORIGIN" || name.includes("_STORAGE_"),
    ),
  );
}

// Runs the command as an installation does, with nothing in its
// environment but what is given, to its end.
async function run(env: Record<string, string | undefined>) {
  const child = spawn(process.execPath, ["dist/composition/allow-uploads.js"], {
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const said = { out: "", error: "" };
  child.stdout.on("data", (chunk) => {
    said.out += chunk;
  });
  child.stderr.on("data", (chunk) => {
    said.error += chunk;
  });
  const [code, signal] = await once(child, "close");
  return { code, signal, said };
}

// Whether the storage lets a page of origin send a content to the bucket
// of env, as a browser asks before it sends.
async function lets(env: Record<string, string>, origin: string) {
  const { DRAFTBOX_STORAGE_ENDPOINT, DRAFTBOX_STORAGE_BUCKET } = env;
  const answer = await fetch(
    `${DRAFTBOX_STORAGE_ENDPOINT}/${DRAFTBOX_STORAGE_BUCKET}/prototype/content`,
    {
      method: "OPTIONS",
      headers: {
        origin,
        "access-control-request-method": "PUT",
        "access-control-request-headers":
          "content-type,if-none-match,x-amz-checksum-sha256",
      },
    },
  );
  await answer.body?.cancel();
  return answer.ok;
}

describe("the command that lets the pages send files", () => {
  test("has the bucket take what the pages at the origin of the installation send, and no other, says so and ends", async () => {
    const env = await needed();
    const { DRAFTBOX_STORAGE_BUCKET: bucket } = env;
    const before = await lets(env, APP);

    const ended = await run(env);

    expect(before).toBe(false);
    expect(ended).toMatchObject({ code: 0, signal: null, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toMatchObject([
      {
        level: "info",
        msg: "draftbox lets its pages send files",
        origin: APP,
        bucket,
      },
    ]);
    expect(await lets(env, APP)).toBe(true);
    expect(await lets(env, "https://elsewhere.example")).toBe(false);
  });

  test("lets the pages of the new origin alone when the origin changed", async () => {
    const env = await needed();
    await run(env);

    const ended = await run({ ...env, DRAFTBOX_ORIGIN: "https://new.example" });

    expect(ended).toMatchObject({ code: 0, signal: null });
    expect(await lets(env, "https://new.example")).toBe(true);
    expect(await lets(env, APP)).toBe(false);
  });

  test.each([
    [{ DRAFTBOX_ORIGIN: undefined }, "missing-origin"],
    [{ DRAFTBOX_STORAGE_BUCKET: undefined }, "missing-storage-bucket"],
    [{ DRAFTBOX_LOG_LEVEL: "loud" }, "invalid-log-level"],
  ])(
    "fails with %o, tells why and leaves the bucket as it was",
    async (different, error) => {
      const env = await needed();

      const ended = await run({ ...env, ...different });

      expect(ended).toMatchObject({
        code: 1,
        signal: null,
        said: { error: "" },
      });
      expect(recordsOf(ended.said.out)).toMatchObject([
        {
          level: "fatal",
          msg: "draftbox cannot let its pages send files",
          err: error,
        },
      ]);
      expect(await lets(env, APP)).toBe(false);
    },
  );

  test("fails when the storage does not answer, or refuses, and ends", async () => {
    const env = await needed();
    const nowhere = `http://127.0.0.1:${await freePort()}`;

    const unreachable = await run({
      ...env,
      DRAFTBOX_STORAGE_ENDPOINT: nowhere,
    });
    const refused = await run({
      ...env,
      DRAFTBOX_STORAGE_SECRET_ACCESS_KEY: "another-secret",
    });

    expect(unreachable).toMatchObject({ code: 1, said: { error: "" } });
    expect(recordsOf(unreachable.said.out)).toMatchObject([
      {
        level: "fatal",
        msg: "draftbox cannot let its pages send files",
        err: { type: "StorageUnreachableError" },
      },
    ]);
    expect(refused).toMatchObject({ code: 1, said: { error: "" } });
    expect(recordsOf(refused.said.out)).toMatchObject([
      { level: "fatal", err: { type: "StorageError", message: "403" } },
    ]);
    expect(await lets(env, APP)).toBe(false);
  });

  test("ends with what is thrown and caught nowhere, written as a record", async () => {
    const ended = await run({
      ...(await needed()),
      NODE_OPTIONS: `--import=${UNHANDLED}`,
    });

    expect(ended).toMatchObject({ code: 1, signal: null, said: { error: "" } });
    expect(recordsOf(ended.said.out)).toContainEqual(
      expect.objectContaining({ level: "fatal", msg: "draftbox fails" }),
    );
  });
});
