import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { parseConfig } from "../../src/composition/config.ts";
import { draftbox } from "../../src/composition/draftbox.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { inMemoryStore } from "../application/in-memory-store.ts";
import { unwrap } from "../unwrap.ts";

const APP = "https://draftbox.example";
const PROTOTYPES = "prototypes.example";
const owner = "owner@example.com";
const guest = "guest@example.com";
const PAGE = "<h1>Hero</h1>";
const BYTES = new TextEncoder().encode(PAGE);
const page = {
  path: "index.html",
  hash: createHash("sha256").update(BYTES).digest("hex"),
  size: BYTES.length,
};

async function json(response: Promise<Response>) {
  return JSON.parse(await (await response).text());
}

function setup() {
  const store = inMemoryStore();
  const reported: unknown[] = [];
  const app = draftbox(
    unwrap(
      parseConfig({
        DRAFTBOX_ORIGIN: APP,
        DRAFTBOX_PROTOTYPES_DOMAIN: PROTOTYPES,
        DRAFTBOX_CREATORS: owner,
        DRAFTBOX_STORAGE_ENDPOINT: "https://storage.example",
        DRAFTBOX_STORAGE_REGION: "region",
        DRAFTBOX_STORAGE_BUCKET: "bucket",
        DRAFTBOX_STORAGE_ACCESS_KEY_ID: "key-id",
        DRAFTBOX_STORAGE_SECRET_ACCESS_KEY: "key-secret",
      }),
    ),
    {
      ...store,
      // The session of these tests is a header that names who asks.
      authenticate: async (request) => {
        const parsed = parseEmail(request.headers.get("x-actor") ?? "");
        return parsed.ok ? parsed.value : undefined;
      },
      report: (error) => reported.push(error),
    },
  );
  async function call(as: string, method: string, url: string, body?: unknown) {
    const response = await app(
      new Request(url, {
        method,
        headers: {
          "x-actor": as,
          origin: APP,
          "content-type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    return response;
  }
  return { store, call, reported };
}

describe("draftbox", () => {
  test("an owner creates a space and a prototype, publishes it and shares it; the guest opens it at the prototype's address", async () => {
    const { store, call, reported } = setup();
    const before = Date.now();

    const space = await json(
      call(owner, "POST", `${APP}/api/spaces`, { name: "Landing" }),
    );
    const prototype = await json(
      call(owner, "POST", `${APP}/api/spaces/${space.slug}/prototypes`, {
        label: "Hero",
      }),
    );
    const versions = `${APP}/api/prototypes/${prototype.id}/versions`;
    const prepared = await json(
      call(owner, "POST", `${versions}/prepare`, { files: [page] }),
    );
    const sent = await store.send(prepared.missing[0].upload, BYTES);
    const published = await call(owner, "POST", versions, { files: [page] });
    const site = `https://${prototype.id}.${PROTOTYPES}/`;
    const refused = await call(guest, "GET", site);
    const shared = await call(
      owner,
      "PUT",
      `${APP}/api/spaces/${space.slug}/viewers/${guest}`,
    );
    const opened = await call(guest, "GET", site);
    const elsewhere = await call(
      guest,
      "GET",
      `https://${prototype.id}.draftbox.example/`,
    );

    expect(prepared.missing).toMatchObject([
      { hash: page.hash, size: page.size },
    ]);
    expect(sent).toBe(true);
    expect(published.status).toBe(200);
    expect(refused.status).toBe(404);
    expect(shared.status).toBe(204);
    expect(opened.status).toBe(200);
    expect(await opened.text()).toBe(PAGE);
    expect(elsewhere.status).toBe(404);
    expect(space.slug).not.toBe(prototype.id);
    expect(Date.parse(space.createdAt)).toBeGreaterThanOrEqual(before);
    expect(Date.parse(space.createdAt)).toBeLessThanOrEqual(Date.now());
    expect(reported).toEqual([]);
  });

  test("lets only who the configuration names create a space", async () => {
    const { call } = setup();

    const response = await call(guest, "POST", `${APP}/api/spaces`, {
      name: "Landing",
    });

    expect(response.status).toBe(403);
    expect(JSON.parse(await response.text())).toMatchObject({
      code: "creator-not-allowed",
    });
  });

  test("lists the spaces someone owns, and their prototypes, and takes access back", async () => {
    const { call } = setup();
    const space = await json(
      call(owner, "POST", `${APP}/api/spaces`, { name: "Landing" }),
    );
    const prototypes = `${APP}/api/spaces/${space.slug}/prototypes`;
    const prototype = await json(
      call(owner, "POST", prototypes, { label: "Hero" }),
    );
    const viewer = `${APP}/api/spaces/${space.slug}/viewers/${guest}`;
    await call(owner, "PUT", viewer);

    const spaces = await call(owner, "GET", `${APP}/api/spaces`);
    const seen = await call(guest, "GET", prototypes);
    const revoked = await call(owner, "DELETE", viewer);
    const hidden = await call(guest, "GET", prototypes);

    expect(JSON.parse(await spaces.text())).toEqual({ spaces: [space] });
    expect(JSON.parse(await seen.text())).toEqual({
      prototypes: [prototype],
    });
    expect(revoked.status).toBe(204);
    expect(hidden.status).toBe(404);
  });

  test("answers not found at a host that is neither the application's nor a prototype's", async () => {
    const { call } = setup();

    const response = await call(owner, "GET", "https://www.other.example/");

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  });

  test("does not answer as the API at a prototype's address", async () => {
    const { call } = setup();

    const response = await call(
      owner,
      "POST",
      `https://p1aaaaaaaaaa.${PROTOTYPES}/api/spaces`,
      { name: "Landing" },
    );

    expect(response.status).toBe(405);
  });
});
