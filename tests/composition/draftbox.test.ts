import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { systemClock } from "../../src/adapters/system/clock.ts";
import { parseConfig } from "../../src/composition/config.ts";
import { draftbox } from "../../src/composition/draftbox.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import { inMemoryIdentityProvider } from "../application/in-memory-identity-provider.ts";
import { inMemoryStore } from "../application/in-memory-store.ts";
import { signIn } from "../signed-in.ts";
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
  const identity = inMemoryIdentityProvider();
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
        DRAFTBOX_OIDC_ISSUER: "https://accounts.example",
        DRAFTBOX_OIDC_CLIENT_ID: "client-id",
        DRAFTBOX_OIDC_CLIENT_SECRET: "client-secret",
      }),
    ),
    {
      ...store,
      identity: identity.provider,
      report: (error) => reported.push(error),
    },
  );
  const session = signIn(store, systemClock);
  async function call(as: string, method: string, url: string, body?: unknown) {
    const response = await app(
      new Request(url, {
        method,
        headers: {
          cookie: await session.cookie(as),
          origin: APP,
          "content-type": "application/json",
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    return response;
  }
  // Asks as someone who came to the address of a prototype signed in.
  async function view(as: string, prototypeId: string, url: string) {
    const id = unwrap(parsePrototypeId(prototypeId));
    return app(
      new Request(url, {
        headers: { cookie: await session.cookieAt(id, as) },
      }),
    );
  }
  return { store, call, view, reported, app, identity };
}

describe("draftbox", () => {
  test("an owner creates a space and a prototype, publishes it and shares it; the guest opens it at the prototype's address", async () => {
    const { store, call, view, reported } = setup();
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
    const refused = await view(guest, prototype.id, site);
    const shared = await call(
      owner,
      "PUT",
      `${APP}/api/spaces/${space.slug}/viewers/${guest}`,
    );
    const opened = await view(guest, prototype.id, site);
    const elsewhere = await view(
      guest,
      prototype.id,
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

  test("signs someone in through the identity provider, and out", async () => {
    const { app, identity } = setup();
    const kept = (response: Response, name: string) =>
      response.headers
        .getSetCookie()
        .map((cookie) => cookie.split(";", 1).join(""))
        .find((pair) => pair.startsWith(`${name}=`)) ?? "";
    const ask = (method: string, url: string, cookie: string) =>
      app(new Request(url, { method, headers: { cookie, origin: APP } }));

    const sent = await ask("GET", `${APP}/sign-in`, "");
    const back = await identity.prove(sent.headers.get("location") ?? "", {
      email: guest,
    });
    const returned = await ask(
      "GET",
      `${APP}/sign-in/callback?${back}`,
      kept(sent, "__Host-sign-in"),
    );
    const cookie = kept(returned, "__Host-session");
    const signedIn = await ask("GET", `${APP}/api/session`, cookie);
    const out = await ask("DELETE", `${APP}/api/session`, cookie);
    const after = await ask("GET", `${APP}/api/session`, cookie);
    const elsewhere = await ask(
      "GET",
      `https://p1aaaaaaaaaa.${PROTOTYPES}/sign-in`,
      "",
    );

    expect(returned.status).toBe(303);
    expect(JSON.parse(await signedIn.text())).toEqual({ email: guest });
    expect(out.status).toBe(204);
    expect(after.status).toBe(401);
    expect(elsewhere.status).toBe(401);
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
