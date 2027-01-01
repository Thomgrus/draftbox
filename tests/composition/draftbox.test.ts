import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { systemClock } from "../../src/adapters/system/clock.ts";
import { parseConfig } from "../../src/composition/config.ts";
import { draftbox } from "../../src/composition/draftbox.ts";
import { APPLICATION_HEADERS } from "../adapters/http/expected-headers.ts";
import { noAuthorizationServer } from "../adapters/http/no-authorization-server.ts";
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

// What a browser says when someone goes to an address.
const VISIT = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };

// The name and value of the cookie an answer sets whose name starts so.
function kept(response: Response, name: string) {
  return (
    response.headers
      .getSetCookie()
      .map((cookie) => cookie.split(";", 1).join(""))
      .find((pair) => pair.startsWith(name)) ?? ""
  );
}

async function json(response: Promise<Response>) {
  return JSON.parse(await (await response).text());
}

function setup(
  ready: () => Promise<boolean> = async () => true,
  routed?: (route: string) => void,
  publicLinks: "on" | "off" = "on",
) {
  const store = inMemoryStore();
  const identity = inMemoryIdentityProvider();
  const reported: unknown[] = [];
  const app = draftbox(
    unwrap(
      parseConfig({
        DRAFTBOX_ORIGIN: APP,
        DRAFTBOX_PROTOTYPES_DOMAIN: PROTOTYPES,
        DRAFTBOX_CREATORS: owner,
        DRAFTBOX_PUBLIC_LINKS: publicLinks,
        DATABASE_URL: "postgres://user:secret@db.example/draftbox",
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
      authorizationServer: noAuthorizationServer,
      assets: new Map(),
      report: (error) => reported.push(error),
      ready,
      routed,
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
  // Goes to an address as someone signed in at the application, the way a
  // browser does: to the application for a pass, and back with it.
  async function view(as: string, url: string) {
    const visit = await app(new Request(url, { headers: VISIT }));
    if (visit.status !== 303) return visit;
    const pass = await app(
      new Request(visit.headers.get("location") ?? "", {
        headers: { cookie: await session.cookie(as) },
      }),
    );
    // Sent to a page of the application, not for a pass.
    return pass.status === 303 ? arrive(visit, pass) : pass;
  }
  // Brings back the pass an answer of the application carries, to where a
  // visit left from, and follows to where the visit was going.
  async function arrive(visit: Response, pass: Response) {
    const back = await app(
      new Request(pass.headers.get("location") ?? "", {
        headers: { ...VISIT, cookie: kept(visit, "__Host-pass-") },
      }),
    );
    if (back.status !== 303) return back;
    return app(
      new Request(back.headers.get("location") ?? "", {
        headers: { cookie: kept(back, "__Host-prototype-session=") },
      }),
    );
  }
  return { store, call, view, arrive, reported, app, identity };
}

describe("draftbox", () => {
  test("the page that publishes may send to the bucket that the installation names for its storage, and to nothing else of that storage", async () => {
    const { call } = setup();
    const space = await json(
      call(owner, "POST", `${APP}/api/spaces`, { name: "Landing" }),
    );
    const prototype = await json(
      call(owner, "POST", `${APP}/api/spaces/${space.slug}/prototypes`, {
        label: "Hero",
      }),
    );

    const page = await call(
      owner,
      "GET",
      `${APP}/spaces/${space.slug}/prototypes/${prototype.id}`,
    );

    expect(page.status).toBe(200);
    expect(page.headers.get("content-security-policy")).toMatch(
      /; connect-src 'self' https:\/\/storage\.example\/bucket\/$/,
    );
  });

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
    const refused = await view(guest, site);
    const shared = await call(
      owner,
      "PUT",
      `${APP}/api/spaces/${space.slug}/viewers/${guest}`,
    );
    const opened = await view(guest, site);
    const elsewhere = await view(
      guest,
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
    const ask = (method: string, url: string, cookie: string) =>
      app(new Request(url, { method, headers: { cookie, origin: APP } }));

    const sent = await ask("GET", `${APP}/sign-in`, "");
    const back = await identity.prove(sent.headers.get("location") ?? "", {
      email: guest,
    });
    const returned = await ask(
      "GET",
      `${APP}/sign-in/callback?${back}`,
      kept(sent, "__Host-sign-in="),
    );
    const cookie = kept(returned, "__Host-session=");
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

  test("someone who visits a prototype signs in on the way and arrives at the page they asked for", async () => {
    const { store, call, arrive, app, identity, reported } = setup();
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
    await store.send(prepared.missing[0].upload, BYTES);
    await call(owner, "POST", versions, { files: [page] });
    await call(
      owner,
      "PUT",
      `${APP}/api/spaces/${space.slug}/viewers/${guest}`,
    );
    const follow = (from: Response, cookie: string) =>
      app(
        new Request(new URL(from.headers.get("location") ?? "", APP), {
          headers: { cookie },
        }),
      );

    const visit = await app(
      new Request(`https://${prototype.id}.${PROTOTYPES}/index.html?a=1`, {
        headers: VISIT,
      }),
    );
    const asked = await follow(visit, "");
    const back = await identity.prove(asked.headers.get("location") ?? "", {
      email: guest,
    });
    const returned = await app(
      new Request(`${APP}/sign-in/callback?${back}`, {
        headers: {
          cookie: [
            kept(asked, "__Host-sign-in="),
            kept(asked, "__Host-pass-wanted="),
          ].join("; "),
        },
      }),
    );
    const arrived = await arrive(visit, returned);

    expect(arrived.status).toBe(200);
    expect(await arrived.text()).toBe(PAGE);
    expect(reported).toEqual([]);
  });

  test("someone who opens a prototype with the wrong account changes it, and arrives with the right one", async () => {
    const { store, call, app, identity, reported } = setup();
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
    await store.send(prepared.missing[0].upload, BYTES);
    await call(owner, "POST", versions, { files: [page] });
    await call(
      owner,
      "PUT",
      `${APP}/api/spaces/${space.slug}/viewers/${guest}`,
    );
    const site = `https://${prototype.id}.${PROTOTYPES}/`;
    // A browser: it keeps the cookies of each host, and follows where it is
    // sent until a page shows or the identity provider asks.
    const jar = new Map<string, Map<string, string>>();
    async function go(to: string) {
      let at = to;
      for (let steps = 0; steps < 12; steps += 1) {
        if (at.startsWith("memory:")) return { at, status: 0, body: "" };
        const { host } = new URL(at);
        const cookies = jar.get(host) ?? new Map<string, string>();
        jar.set(host, cookies);
        const response = await app(
          new Request(at, {
            headers: {
              ...VISIT,
              cookie: [...cookies].map((pair) => pair.join("=")).join("; "),
            },
          }),
        );
        for (const cookie of response.headers.getSetCookie()) {
          const [name = "", value = ""] =
            cookie.split(";", 1)[0]?.split("=") ?? [];
          if (cookie.includes("Max-Age=0")) cookies.delete(name);
          else cookies.set(name, value);
        }
        const next = response.headers.get("location");
        if (next === null) {
          return { at, status: response.status, body: await response.text() };
        }
        at = new URL(next, at).href;
      }
      throw new Error(`goes round at ${at}`);
    }
    const signIn = async (url: string, email: string) =>
      go(`${APP}/sign-in/callback?${await identity.prove(url, { email })}`);

    const asked = await go(site);
    const refused = await signIn(asked.at, "other@example.com");
    const change = /href="([^"]+choose-account)"/.exec(refused.body)?.[1] ?? "";
    const choosing = await go(
      new URL(change.replaceAll("&amp;", "&"), APP).href,
    );
    const declined = await go(
      `${APP}/sign-in/callback?${await identity.decline(choosing.at)}`,
    );
    const again = await go(`${APP}/visits/${prototype.id}`);
    const retry = /class="button main" href="([^"]+)"/.exec(declined.body)?.[1];
    const chosen = await go(
      new URL((retry ?? "").replaceAll("&amp;", "&"), APP).href,
    );
    const arrived = await signIn(chosen.at, guest);

    expect(refused).toMatchObject({
      at: `${APP}/visits/${prototype.id}`,
      status: 404,
      body: expect.stringContaining("<strong>other@example.com</strong>"),
    });
    expect(declined.body).toContain("<h1>Sign-in did not finish</h1>");
    // Trying again is still changing account.
    expect(retry).toBe(change);
    // Still who they were: changing account signs nobody out by itself.
    expect(again.body).toContain("<strong>other@example.com</strong>");
    expect(arrived).toEqual({ at: site, status: 200, body: PAGE });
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

  test("deletes a prototype, which answers no more at its address", async () => {
    const { store, call, view, reported } = setup();
    const space = await json(
      call(owner, "POST", `${APP}/api/spaces`, { name: "Landing" }),
    );
    const prototypes = `${APP}/api/spaces/${space.slug}/prototypes`;
    const prototype = await json(
      call(owner, "POST", prototypes, { label: "Hero" }),
    );
    const versions = `${APP}/api/prototypes/${prototype.id}/versions`;
    const prepared = await json(
      call(owner, "POST", `${versions}/prepare`, { files: [page] }),
    );
    await store.send(prepared.missing[0].upload, BYTES);
    await call(owner, "POST", versions, { files: [page] });
    const site = `https://${prototype.id}.${PROTOTYPES}/`;
    const opened = await view(owner, site);

    const deleted = await call(
      owner,
      "DELETE",
      `${APP}/api/prototypes/${prototype.id}`,
    );
    const closed = await view(owner, site);
    const republished = await call(owner, "POST", versions, { files: [page] });

    expect(opened.status).toBe(200);
    expect(deleted.status).toBe(204);
    expect(closed.status).toBe(404);
    expect(republished.status).toBe(404);
    expect(await json(call(owner, "GET", prototypes))).toEqual({
      prototypes: [],
    });
    expect(reported).toEqual([]);
  });

  test.each([
    ["on", 200],
    ["off", 303],
  ] as const)(
    "with public links %s, answers who goes signed out to a prototype made public with %i, and gives them nothing at the application",
    async (publicLinks, status) => {
      const { store, call, app } = setup(
        async () => true,
        undefined,
        publicLinks,
      );
      const space = await json(
        call(owner, "POST", `${APP}/api/spaces`, { name: "Landing" }),
      );
      const spaceAt = `${APP}/api/spaces/${space.slug}`;
      const prototype = await json(
        call(owner, "POST", `${spaceAt}/prototypes`, { label: "Hero" }),
      );
      const versions = `${APP}/api/prototypes/${prototype.id}/versions`;
      const prepared = await json(
        call(owner, "POST", `${versions}/prepare`, { files: [page] }),
      );
      await store.send(prepared.missing[0].upload, BYTES);
      await call(owner, "POST", versions, { files: [page] });
      const site = `https://${prototype.id}.${PROTOTYPES}/`;
      const at = `${APP}/spaces/${space.slug}/prototypes/${prototype.id}`;

      const made = await call(owner, "POST", `${at}/public`);
      const opened = await app(new Request(site, { headers: VISIT }));
      const answers = [
        await call(guest, "GET", at),
        await call(guest, "GET", `${at}/preview`),
        await call(guest, "GET", `${APP}/spaces/${space.slug}`),
        await call(guest, "GET", spaceAt),
        await call(guest, "GET", `${spaceAt}/prototypes`),
      ];
      const closed = await call(owner, "POST", `${at}/public/removal`);
      const after = await app(new Request(site, { headers: VISIT }));

      expect(made.status).toBe(publicLinks === "on" ? 303 : 404);
      expect(opened.status).toBe(status);
      expect(answers.map((answer) => answer.status)).toEqual(
        answers.map(() => 404),
      );
      expect(closed.status).toBe(303);
      expect(after.headers.get("location")).toMatch(/\/pass\?prototype=/);
    },
  );

  test("shows someone the spaces they own on the home page, those shared with them, and a way to create one only to who may", async () => {
    const { call } = setup();
    const space = await json(
      call(owner, "POST", `${APP}/api/spaces`, { name: "Landing" }),
    );

    const mine = await (await call(owner, "GET", `${APP}/`)).text();
    const theirs = await (await call(guest, "GET", `${APP}/`)).text();
    await call(
      owner,
      "PUT",
      `${APP}/api/spaces/${space.slug}/viewers/${guest}`,
    );
    const shared = await (await call(guest, "GET", `${APP}/`)).text();

    expect(mine).toContain(`<a href="/spaces/${space.slug}">Landing</a>`);
    expect(mine).toContain('href="/spaces/new"');
    expect(theirs).not.toContain(">Landing</a>");
    expect(theirs).not.toContain('href="/spaces/new"');
    expect(shared).toContain(
      `<h2>Shared with me</h2><ul class="list"><li><a href="/spaces/${space.slug}">Landing</a>`,
    );
  });

  test("answers not found at a host that is neither the application's nor a prototype's", async () => {
    const { call } = setup();

    const response = await call(owner, "GET", "https://www.other.example/");

    expect(response.status).toBe(404);
    expect(await response.text()).toBe("");
  });

  test("answers with a page at the address of the application, and at any address there that is neither the API's nor one for signing in", async () => {
    const { call } = setup();

    const home = await call(owner, "GET", `${APP}/`);
    const nowhere = await call(owner, "GET", `${APP}/apiary`);
    const api = await call(owner, "GET", `${APP}/api/nowhere`);
    const signing = await call(owner, "POST", `${APP}/sign-in`);

    expect(home.status).toBe(200);
    expect(await home.text()).toContain("<h1>Spaces</h1>");
    expect(nowhere.status).toBe(404);
    expect(await nowhere.text()).toContain("<h1>Page not found</h1>");
    expect(api.headers.get("content-type")).toBe("application/problem+json");
    expect(signing.status).toBe(404);
    expect(await signing.text()).toBe("");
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

describe("the route of each request", () => {
  test.each([
    [
      "GET",
      `${APP}/api/spaces/landing/prototypes`,
      "/api/spaces/:slug/prototypes",
    ],
    ["DELETE", `${APP}/api/session`, "/api/session"],
    [
      "GET",
      `${APP}/spaces/landing/prototypes/p1aaaaaaaaaa`,
      "/spaces/:slug/prototypes/:id",
    ],
    ["GET", `${APP}/assets/v1/styles.css`, "/assets/:version/:name{.+}"],
    ["GET", `${APP}/sign-in`, "/sign-in"],
    ["GET", `${APP}/livez`, "/livez"],
    [
      "GET",
      `https://p1aaaaaaaaaa.${PROTOTYPES}/someone@example.org.html`,
      "/*",
    ],
    ["POST", `https://www.other.example/someone@example.org`, "/*"],
  ])("of %s %s is told as %s", async (method, url, route) => {
    const told: string[] = [];
    const { call } = setup(undefined, (each) => told.push(each));

    await call(owner, method, url);

    expect(told).toEqual([route]);
  });

  test.each([
    ["GET", `${APP}/api/someone@example.org`],
    ["GET", `${APP}/someone@example.org`],
    ["POST", `${APP}/sign-in`],
  ])("is told of no %s %s, which no route answers", async (method, url) => {
    const told: string[] = [];
    const { call } = setup(undefined, (each) => told.push(each));

    const response = await call(owner, method, url);

    expect(response.status).toBe(404);
    expect(told).toEqual([]);
  });
});

// The addresses an orchestrator may ask at: its own name for the instance,
// an address of it in either version, and a name under no host of the
// application.
const INSTANCES = [
  "https://draftbox.example",
  "http://10.0.0.7:8080",
  "http://[fd00::7]:8080",
  `https://${PROTOTYPES}`,
  "http://draftbox-1.internal",
];

describe("the probes of an orchestrator", () => {
  test.each(INSTANCES)(
    "tell it at %s that the instance runs and can serve, to keep for no time",
    async (instance) => {
      const { app } = setup();

      const live = await app(new Request(`${instance}/livez`));
      const ready = await app(new Request(`${instance}/readyz`));

      for (const answer of [live, ready]) {
        expect(answer.status).toBe(200);
        expect(Object.fromEntries(answer.headers)).toEqual({
          ...APPLICATION_HEADERS,
          "cache-control": "no-store",
          "content-type": "text/plain; charset=UTF-8",
        });
        expect(await answer.text()).toBe("ok");
      }
    },
  );

  test("tell it that an instance that is not ready cannot serve, and that it runs while it waits to know", async () => {
    const { app } = setup(async () => false);
    const { app: waiting } = setup(() => new Promise(() => {}));

    const ready = await app(new Request(`${APP}/readyz`));
    const live = await waiting(new Request(`${APP}/livez`));

    expect(ready.status).toBe(503);
    expect(ready.headers.get("cache-control")).toBe("no-store");
    expect(await ready.text()).toBe("");
    expect(live.status).toBe(200);
  });

  test("answer a HEAD as a GET, without the body", async () => {
    const { app } = setup();

    const answer = await app(new Request(`${APP}/readyz`, { method: "HEAD" }));

    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe("");
  });

  test("leave a prototype's files at their paths on its site", async () => {
    const { store, call, view } = setup();
    const space = await json(
      call(owner, "POST", `${APP}/api/spaces`, { name: "Landing" }),
    );
    const prototype = await json(
      call(owner, "POST", `${APP}/api/spaces/${space.slug}/prototypes`, {
        label: "Hero",
      }),
    );
    const versions = `${APP}/api/prototypes/${prototype.id}/versions`;
    const probe = { ...page, path: "readyz" };
    const prepared = await json(
      call(owner, "POST", `${versions}/prepare`, { files: [page, probe] }),
    );
    await store.send(prepared.missing[0].upload, BYTES);
    await call(owner, "POST", versions, { files: [page, probe] });

    const opened = await view(
      owner,
      `https://${prototype.id}.${PROTOTYPES}/readyz`,
    );

    expect(opened.status).toBe(200);
    expect(await opened.text()).toBe(PAGE);
  });
});
