import { describe, expect, test } from "vitest";
import { httpApi } from "../../../src/adapters/http/api.ts";
import { createPrototype } from "../../../src/application/create-prototype.ts";
import { createSpace } from "../../../src/application/create-space.ts";
import { deletePrototype } from "../../../src/application/delete-prototype.ts";
import { deleteSpace } from "../../../src/application/delete-space.ts";
import { grantAccess } from "../../../src/application/grant-access.ts";
import { listMySpaces } from "../../../src/application/list-my-spaces.ts";
import {
  makePrivate,
  makePublic,
} from "../../../src/application/open-prototype.ts";
import { prepareVersion } from "../../../src/application/prepare-version.ts";
import { publishVersion } from "../../../src/application/publish-version.ts";
import { revokeAccess } from "../../../src/application/revoke-access.ts";
import { viewPrototype } from "../../../src/application/view-prototype.ts";
import { viewSpace } from "../../../src/application/view-space.ts";
import {
  type AgentScope,
  allowed,
  parseClientId,
  parseGrantId,
} from "../../../src/domain/agent.ts";
import { parseEmail } from "../../../src/domain/email.ts";
import { LIMITS } from "../../../src/domain/limits.ts";
import { parsePrototypeId } from "../../../src/domain/prototype.ts";
import { parseSpaceSlug } from "../../../src/domain/space.ts";
import { inMemoryStore } from "../../application/in-memory-store.ts";
import { signIn } from "../../signed-in.ts";
import { unwrap } from "../../unwrap.ts";
import { APPLICATION_HEADERS } from "./expected-headers.ts";

const ORIGIN = "https://draftbox.example";
const owner = "owner@example.com";
const viewer = "viewer@example.com";
const outsider = "outsider@example.com";
const now = "2026-03-01T00:00:00.000Z";
const slug = "space1xxxxxx";
const prototypeId = "proto1xxxxxx";
const page = { path: "index.html", hash: "a".repeat(64), size: 120 };

type Call = {
  readonly as?: string | null;
  readonly body?: unknown;
  readonly origin?: string | null;
};

type Overrides = Partial<Parameters<typeof httpApi>[0]>;

function setup(overrides: Overrides = {}) {
  const store = inMemoryStore();
  const clock = { now: () => new Date(now) };
  let spaces = 0;
  let prototypes = 0;
  const ids = {
    spaceSlug() {
      spaces += 1;
      return unwrap(parseSpaceSlug(`space${spaces}`.padEnd(12, "x")));
    },
    prototypeId() {
      prototypes += 1;
      return unwrap(parsePrototypeId(`proto${prototypes}`.padEnd(12, "x")));
    },
  };
  const reported: unknown[] = [];
  const session = signIn(store, clock);
  const api = httpApi({
    resolveSession: session.resolveSession,
    closeSession: session.closeSession,
    origin: ORIGIN,
    report: (error) => reported.push(error),
    createSpace: createSpace({
      ...store,
      ids,
      clock,
      creators: { includes: (actor) => actor !== outsider },
    }),
    listMySpaces: listMySpaces(store),
    createPrototype: createPrototype({ ...store, ids, clock }),
    deletePrototype: deletePrototype({ ...store, clock }),
    makePublic: makePublic({ ...store, clock }),
    makePrivate: makePrivate(store),
    publicLinks: store.publicLinks,
    deleteSpace: deleteSpace({ ...store, clock }),
    viewSpace: viewSpace(store),
    viewPrototype: viewPrototype(store),
    grantAccess: grantAccess(store),
    revokeAccess: revokeAccess(store),
    prepareVersion: prepareVersion({ ...store, clock }),
    publishVersion: publishVersion({ ...store, clock }),
    ...overrides,
  });
  async function call(method: string, path: string, options: Call = {}) {
    const { as = owner, body, origin = ORIGIN } = options;
    const response = await api(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          ...(as === null ? {} : { cookie: await session.cookie(as) }),
          ...(origin === null ? {} : { origin }),
        },
        ...(body === undefined
          ? {}
          : { body: typeof body === "string" ? body : JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return {
      status: response.status,
      type: response.headers.get("content-type"),
      cache: response.headers.get("cache-control"),
      body: text === "" ? undefined : JSON.parse(text),
    };
  }
  // A space of owner that holds one prototype.
  async function seeded() {
    await call("POST", "/api/spaces", { body: { name: "Landing pages" } });
    await call("POST", `/api/spaces/${slug}/prototypes`, {
      body: { label: "Hero v2" },
    });
  }
  return { api, call, seeded, reported, session, store, upload: store.upload };
}

function refusal(status: number, code: string) {
  return {
    status,
    type: "application/problem+json",
    cache: "no-store",
    body: { status, code },
  };
}

describe("the session", () => {
  const TOKEN = "A".repeat(43);

  // What tells a browser to forget the session cookie, in any order: the
  // cookie emptied and already expired, with the path and the encryption
  // its name demands.
  const FORGET = ["Max-Age=0", "Path=/", "Secure", "__Host-session="];

  function told(response: Response) {
    return {
      status: response.status,
      cookie: response.headers.get("set-cookie")?.split("; ").sort(),
      clearing: response.headers.get("clear-site-data"),
      cache: response.headers.get("cache-control"),
    };
  }

  const SIGNED_OUT = {
    status: 204,
    cookie: FORGET,
    clearing: '"cache", "storage"',
    cache: "no-store",
  };

  function setupSession(overrides: Overrides = {}) {
    const { api, session, reported } = setup(overrides);
    const ask = (method: string, cookie?: string, origin = ORIGIN) =>
      api(
        new Request(`${ORIGIN}/api/session`, {
          method,
          headers: { origin, ...(cookie === undefined ? {} : { cookie }) },
        }),
      );
    return { ask, session, reported };
  }

  test("tells who is signed in", async () => {
    const { call } = setup();

    expect(await call("GET", "/api/session", { as: viewer })).toEqual({
      status: 200,
      type: "application/json",
      cache: "no-store",
      body: { email: viewer },
    });
  });

  test("is found among other cookies, one with a name that begins alike, whatever the spaces around them", async () => {
    const { ask, session } = setupSession();
    const cookie = await session.cookie(owner);

    const response = await ask(
      "GET",
      `theme=dark;  ${cookie} ; __Host-session2=1; other=1`,
    );

    expect(response.status).toBe(200);
  });

  test.each([
    ["a cookie of another name", (c: string) => c.replace("__Host-", "")],
    ["the name in small letters", (c: string) => c.replace("H", "h")],
    ["a name that only ends alike", (c: string) => `x${c}`],
    ["the token twice", (c: string) => `${c}; ${c}`],
    ["another token first", (c: string) => `__Host-session=${TOKEN}; ${c}`],
    ["another token after", (c: string) => `${c}; __Host-session=${TOKEN}`],
    ["a token that is cut short", (c: string) => c.slice(0, -1)],
    ["a token of no session", () => `__Host-session=${TOKEN}`],
  ])("is not taken from %s", async (_, spoil) => {
    const { ask, session } = setupSession();
    const cookie = spoil(await session.cookie(owner));

    const response = await ask("GET", cookie);

    expect(response.status).toBe(401);
  });

  test("ends when signing out, and the browser is told to forget it", async () => {
    const { ask, session } = setupSession();
    const cookie = await session.cookie(owner);
    const other = await session.cookie(owner);

    const out = await ask("DELETE", cookie);

    expect(told(out)).toEqual(SIGNED_OUT);
    expect((await ask("GET", cookie)).status).toBe(401);
    expect((await ask("GET", other)).status).toBe(200);
  });

  test.each([
    ["no session", undefined],
    ["a session that is unknown", `__Host-session=${TOKEN}`],
    ["something that is no token", "__Host-session=x"],
  ])("signs out a browser that shows %s", async (_, cookie) => {
    const { ask } = setupSession();

    const out = await ask("DELETE", cookie);

    expect(told(out)).toEqual(SIGNED_OUT);
  });

  test("does not tell a browser it is signed out when the session could not be ended", async () => {
    const failure = new Error("storage is down");
    const { ask, session, reported } = setupSession({
      closeSession: {
        async execute() {
          throw failure;
        },
      },
    });

    const out = await ask("DELETE", await session.cookie(owner));

    expect(out.status).toBe(500);
    expect(out.headers.get("set-cookie")).toBeNull();
    expect(reported).toEqual([failure]);
  });

  test("is not ended by a page of another origin", async () => {
    const { ask, session } = setupSession();
    const cookie = await session.cookie(owner);

    const out = await ask("DELETE", cookie, "https://evil.example");

    expect(out.status).toBe(403);
    expect(out.headers.get("set-cookie")).toBeNull();
    expect((await ask("GET", cookie)).status).toBe(200);
  });
});

describe("every route", () => {
  test("refuses a request with no session", async () => {
    const { call } = setup();

    expect(await call("GET", "/api/spaces", { as: null })).toEqual(
      refusal(401, "unauthenticated"),
    );
  });

  test.each([
    ["another origin", "https://proto1xxxxxx.draftbox.example"],
    ["no origin", null],
  ])(
    "refuses a change sent from %s, and changes nothing",
    async (_, origin) => {
      const { call } = setup();

      const refused = await call("POST", "/api/spaces", {
        body: { name: "Landing pages" },
        origin,
      });

      const viewers = `/api/spaces/${slug}/viewers/${encodeURIComponent(viewer)}`;

      expect(refused).toEqual(refusal(403, "cross-origin"));
      expect((await call("GET", "/api/spaces")).body).toEqual({ spaces: [] });
      expect(await call("PUT", viewers, { origin })).toEqual(
        refusal(403, "cross-origin"),
      );
      expect(await call("DELETE", viewers, { origin })).toEqual(
        refusal(403, "cross-origin"),
      );
    },
  );

  test.each([
    ["another site", "cross-site"],
    ["another prototype", "same-site"],
    ["no page", "none"],
  ])(
    "refuses a change that the browser says comes from %s, whatever origin it names",
    async (_, from) => {
      const { api, session } = setup();

      const response = await api(
        new Request(`${ORIGIN}/api/spaces`, {
          method: "POST",
          headers: {
            cookie: await session.cookie(owner),
            origin: ORIGIN,
            "sec-fetch-site": from,
          },
          body: JSON.stringify({ name: "Landing pages" }),
        }),
      );

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        status: 403,
        code: "cross-origin",
      });
    },
  );

  test.each([
    ["names no origin", {}, 403],
    ["names the origin", { origin: ORIGIN }, 201],
  ])(
    "holds a change that the browser says comes from the application to the origin it names, when it %s",
    async (_, origin, status) => {
      const { api, session } = setup();

      const response = await api(
        new Request(`${ORIGIN}/api/spaces`, {
          method: "POST",
          headers: {
            cookie: await session.cookie(owner),
            "sec-fetch-site": "same-origin",
            ...origin,
          },
          body: JSON.stringify({ name: "Landing pages" }),
        }),
      );

      expect(response.status).toBe(status);
    },
  );

  test.each([["GET"], ["HEAD"]])(
    "answers a %s that names no origin",
    async (method) => {
      const { call } = setup();

      expect((await call(method, "/api/spaces", { origin: null })).status).toBe(
        200,
      );
    },
  );

  test("answers not-found for a path that is no route", async () => {
    const { call } = setup();

    expect(await call("GET", "/api/nothing")).toEqual(
      refusal(404, "not-found"),
    );
  });

  test("refuses a body larger than any manifest", async () => {
    const { call } = setup();

    const refused = await call("POST", "/api/spaces", {
      body: { name: "a".repeat(400 * 1024) },
    });

    expect(refused).toEqual(refusal(413, "request-too-large"));
  });

  test("takes the largest manifest a version may have", async () => {
    const { call, seeded } = setup();
    await seeded();
    const files = Array.from({ length: 200 }, (_, index) => ({
      path:
        index === 0
          ? "index.html"
          : `${index}`.padEnd(507, "\u6f22").concat(".html"),
      hash: "a".repeat(64),
      size: 1,
    }));

    const prepared = await call(
      "POST",
      `/api/prototypes/${prototypeId}/versions/prepare`,
      { body: { files } },
    );

    expect(prepared.status).toBe(200);
  });

  test("keeps a page of another origin from loading an answer", async () => {
    const { api, session } = setup();
    const cookie = await session.cookie(owner);
    const ask = (method: string, path: string) =>
      api(
        new Request(`${ORIGIN}${path}`, {
          method,
          headers: { cookie, origin: ORIGIN },
        }),
      );
    const viewers = `/api/spaces/${slug}/viewers/${encodeURIComponent(viewer)}`;

    for (const response of [
      await ask("GET", "/api/spaces"),
      await ask("DELETE", viewers),
      await ask("GET", "/api/nothing"),
    ]) {
      expect(Object.fromEntries(response.headers)).toMatchObject(
        APPLICATION_HEADERS,
      );
    }
  });

  test("reports an error it did not expect and says nothing of it", async () => {
    const failure = new Error("the database is gone");
    const { call, reported } = setup({
      createSpace: { execute: () => Promise.reject(failure) },
    });

    const answered = await call("POST", "/api/spaces", {
      body: { name: "Landing pages" },
    });

    expect(answered).toEqual(refusal(500, "internal-error"));
    expect(reported).toEqual([failure]);
  });
});

describe("spaces", () => {
  test("creates a space and lists it to its owner", async () => {
    const { call } = setup();
    const space = { slug, name: "Landing pages", createdAt: now };

    const created = await call("POST", "/api/spaces", {
      body: { name: "Landing pages" },
    });

    expect(created).toEqual({
      status: 201,
      type: "application/json",
      cache: "no-store",
      body: space,
    });
    expect(await call("GET", "/api/spaces")).toEqual({
      status: 200,
      type: "application/json",
      cache: "no-store",
      body: { spaces: [space] },
    });
    expect((await call("GET", "/api/spaces", { as: viewer })).body).toEqual({
      spaces: [],
    });
  });

  test.each([
    ["text that is not JSON", "{"],
    ["JSON of another shape", { name: 12 }],
    ["no body", undefined],
  ])("refuses %s as an invalid request", async (_, body) => {
    const { call } = setup();

    expect(await call("POST", "/api/spaces", { body })).toEqual(
      refusal(400, "invalid-request"),
    );
  });

  test.each([
    ["creator-not-allowed", 403],
    ["too-many-spaces", 409],
    ["invalid-space-name", 422],
    ["slug-taken", 503],
  ] as const)("answers %s with %i", async (error, status) => {
    const { call } = setup({
      createSpace: { execute: async () => ({ ok: false, error }) },
    });

    const refused = await call("POST", "/api/spaces", {
      body: { name: "Landing pages" },
    });

    expect(refused).toEqual(refusal(status, error));
  });

  test("refuses someone who may not create spaces", async () => {
    const { call } = setup();

    const refused = await call("POST", "/api/spaces", {
      as: outsider,
      body: { name: "Landing pages" },
    });

    expect(refused).toEqual(refusal(403, "creator-not-allowed"));
  });
});

describe("a refusal of a use case", () => {
  const refusing = (error: string) => ({
    execute: async () => ({ ok: false, error }),
  });
  const versions = `/api/prototypes/${prototypeId}/versions`;
  const prototypes = `/api/spaces/${slug}/prototypes`;
  const viewers = `/api/spaces/${slug}/viewers/v%40example.com`;

  test.each([
    ["createPrototype", "POST", prototypes, "too-many-prototypes", 409],
    ["createPrototype", "POST", prototypes, "prototype-id-taken", 503],
    ["grantAccess", "PUT", viewers, "too-many-grants", 409],
    ["prepareVersion", "POST", `${versions}/prepare`, "too-many-files", 422],
    ["prepareVersion", "POST", `${versions}/prepare`, "removal-under-way", 503],
    ["publishVersion", "POST", versions, "invalid-prototype-file-path", 422],
    ["publishVersion", "POST", versions, "invalid-content-hash", 422],
    ["publishVersion", "POST", versions, "invalid-file-size", 422],
    ["publishVersion", "POST", versions, "duplicate-file-path", 422],
    ["publishVersion", "POST", versions, "file-too-large", 422],
    ["publishVersion", "POST", versions, "version-too-large", 422],
  ])(
    "of %s to %s %s is answered: %s, %i",
    async (useCase, method, path, error, status) => {
      const { call } = setup({ [useCase]: refusing(error) });

      const refused = await call(method, path, {
        body: { label: "Hero v2", files: [page] },
      });

      expect(refused).toEqual(refusal(status, error));
    },
  );
});

describe("prototypes", () => {
  test("adds a prototype to a space and lists it", async () => {
    const { call } = setup();
    await call("POST", "/api/spaces", { body: { name: "Landing pages" } });
    const prototype = {
      id: prototypeId,
      space: slug,
      label: "Hero v2",
      createdAt: now,
      public: false,
    };

    const created = await call("POST", `/api/spaces/${slug}/prototypes`, {
      body: { label: "Hero v2" },
    });

    expect(created.status).toBe(201);
    expect(created.body).toEqual(prototype);
    expect(await call("GET", `/api/spaces/${slug}/prototypes`)).toEqual({
      status: 200,
      type: "application/json",
      cache: "no-store",
      body: { prototypes: [prototype] },
    });
  });

  test.each([
    ["POST", { label: "Hero v2" }],
    ["GET", undefined],
  ])(
    "answers %s on a slug no space can have as a missing space",
    async (method, body) => {
      const { call } = setup();

      expect(
        await call(method, "/api/spaces/Not-A-Slug/prototypes", { body }),
      ).toEqual(refusal(404, "space-not-found"));
    },
  );

  test("refuses a body of another shape", async () => {
    const { call, seeded } = setup();
    await seeded();

    expect(
      await call("POST", `/api/spaces/${slug}/prototypes`, { body: {} }),
    ).toEqual(refusal(400, "invalid-request"));
  });

  test("answers a use case refusal with its status", async () => {
    const { call, seeded } = setup();
    await seeded();

    expect(
      await call("POST", `/api/spaces/${slug}/prototypes`, {
        body: { label: " " },
      }),
    ).toEqual(refusal(422, "invalid-prototype-label"));
    expect(
      await call("GET", `/api/spaces/${slug}/prototypes`, { as: viewer }),
    ).toEqual(refusal(404, "space-not-found"));
  });
});

describe("access", () => {
  test("lets a viewer into the space, then takes that back", async () => {
    const { call, seeded } = setup();
    await seeded();
    const viewers = `/api/spaces/${slug}/viewers/${encodeURIComponent(viewer)}`;
    const seen = () =>
      call("GET", `/api/spaces/${slug}/prototypes`, { as: viewer });

    const granted = await call("PUT", viewers);

    expect(granted).toEqual({
      status: 204,
      type: null,
      cache: "no-store",
      body: undefined,
    });
    expect((await seen()).status).toBe(200);
    expect((await call("DELETE", viewers)).status).toBe(204);
    expect((await seen()).status).toBe(404);
  });

  test("shares one prototype, then takes that back", async () => {
    const { call, seeded } = setup();
    await seeded();
    await call("POST", `/api/spaces/${slug}/prototypes`, {
      body: { label: "Pricing" },
    });
    const share = `/api/spaces/${slug}/prototypes/${prototypeId}/viewers/${encodeURIComponent(viewer)}`;
    const seen = async () => {
      const listed = await call("GET", `/api/spaces/${slug}/prototypes`, {
        as: viewer,
      });
      return listed.status === 200
        ? listed.body.prototypes.map(
            (prototype: { id: string }) => prototype.id,
          )
        : listed.body.code;
    };

    expect((await call("PUT", share)).status).toBe(204);
    expect(await seen()).toEqual([prototypeId]);
    expect((await call("DELETE", share)).status).toBe(204);
    expect(await seen()).toBe("space-not-found");
  });

  test.each([
    ["PUT", "grantAccess"],
    ["DELETE", "revokeAccess"],
  ] as const)(
    "asks on %s for exactly the prototype and the person of the path",
    async (method, useCase) => {
      const asked: unknown[] = [];
      const { call } = setup({
        [useCase]: {
          execute: async (command: unknown) => {
            asked.push(command);
            return { ok: true, value: undefined };
          },
        },
      });

      await call(
        method,
        `/api/spaces/${slug}/prototypes/${prototypeId}/viewers/a+b%40example.com`,
      );

      expect(asked).toEqual([
        {
          actor: owner,
          space: slug,
          email: "a+b@example.com",
          target: { scope: "prototype", prototypeId },
        },
      ]);
    },
  );

  test.each([["PUT"], ["DELETE"]])(
    "answers %s for a prototype of another space, or of none, as a missing space, and changes nothing",
    async (method) => {
      const { call, seeded } = setup();
      await seeded();
      await call(
        "PUT",
        `/api/spaces/${slug}/prototypes/${prototypeId}/viewers/${encodeURIComponent(viewer)}`,
      );
      const other = await call("POST", "/api/spaces", {
        body: { name: "Pricing" },
      });
      const elsewhere = await call(
        "POST",
        `/api/spaces/${other.body.slug}/prototypes`,
        { body: { label: "Pricing" } },
      );
      const person = encodeURIComponent(viewer);

      const answers = [
        await call(
          method,
          `/api/spaces/${slug}/prototypes/${elsewhere.body.id}/viewers/${person}`,
        ),
        await call(
          method,
          `/api/spaces/${slug}/prototypes/proto9xxxxxx/viewers/${person}`,
        ),
      ];
      const told = await call("GET", `/api/prototypes/${elsewhere.body.id}`);
      const kept = await call("GET", `/api/prototypes/${prototypeId}`);

      expect(answers).toEqual([
        refusal(404, "space-not-found"),
        refusal(404, "space-not-found"),
      ]);
      expect(told.body.viewers).toEqual([]);
      expect(kept.body.viewers).toEqual([viewer]);
    },
  );

  test.each([["PUT"], ["DELETE"]])(
    "refuses %s for an address that is not an e-mail",
    async (method) => {
      const { call, seeded } = setup();
      await seeded();

      expect(
        await call(method, `/api/spaces/${slug}/viewers/not-an-email`),
      ).toEqual(refusal(422, "invalid-email"));
    },
  );

  test.each([
    ["a slug no space can have", "/api/spaces/Not-A-Slug/viewers/"],
    [
      "an id no prototype can have",
      `/api/spaces/${slug}/prototypes/Not-An-Id/viewers/`,
    ],
    ["someone who does not own the space", `/api/spaces/${slug}/viewers/`],
  ])("answers %s as a missing space", async (_, path) => {
    const { call, seeded } = setup();
    await seeded();

    expect(
      await call("PUT", `${path}${encodeURIComponent(outsider)}`, {
        as: path.includes("Not") ? owner : viewer,
      }),
    ).toEqual(refusal(404, "space-not-found"));
  });
});

describe("a prototype", () => {
  const prototype = `/api/prototypes/${prototypeId}`;

  test("is told to the owner of its space, with who it is shared with and its versions", async () => {
    const { call, seeded, upload } = setup();
    await seeded();
    const share = `/api/spaces/${slug}/prototypes/${prototypeId}/viewers/${encodeURIComponent(viewer)}`;
    await call("PUT", share);
    upload(unwrap(parsePrototypeId(prototypeId)), page);
    await call("POST", `${prototype}/versions`, { body: { files: [page] } });

    expect(await call("GET", prototype)).toEqual({
      status: 200,
      type: "application/json",
      cache: "no-store",
      body: {
        id: prototypeId,
        space: slug,
        label: "Hero v2",
        createdAt: now,
        public: false,
        viewers: [viewer],
        versions: [{ number: 1, createdAt: now, files: 1, size: 120 }],
      },
    });
  });

  test("is made public by the owner of its space, then private again, and whoever sees it in the space is told which", async () => {
    const { call, seeded } = setup();
    await seeded();
    await call(
      "PUT",
      `/api/spaces/${slug}/viewers/${encodeURIComponent(viewer)}`,
    );
    const isPublic = async () => {
      const told = await call("GET", prototype);
      const listed = await call("GET", `/api/spaces/${slug}/prototypes`, {
        as: viewer,
      });
      return [told.body.public, listed.body.prototypes[0].public];
    };
    const nothingSaid = {
      status: 204,
      type: null,
      cache: "no-store",
      body: undefined,
    };

    expect(await call("PUT", `${prototype}/public`)).toEqual(nothingSaid);
    expect(await isPublic()).toEqual([true, true]);
    // What is so already stays so.
    expect(await call("PUT", `${prototype}/public`)).toEqual(nothingSaid);
    expect(await call("DELETE", `${prototype}/public`)).toEqual(nothingSaid);
    expect(await isPublic()).toEqual([false, false]);
  });

  test.each([["PUT"], ["DELETE"]])(
    "is a missing one to whoever asks to %s it public and does not own its space, as is an id no prototype can have, and nothing changes",
    async (method) => {
      const { call, seeded, store } = setup();
      await seeded();
      await call(
        "PUT",
        `/api/spaces/${slug}/viewers/${encodeURIComponent(viewer)}`,
      );
      // So that either would change something.
      if (method === "DELETE") await call("PUT", `${prototype}/public`);
      const id = unwrap(parsePrototypeId(prototypeId));
      const before = await store.prototypes.findById(id);
      const at = `${prototype}/public`;

      for (const answer of [
        await call(method, at, { as: viewer }),
        await call(method, at, { as: outsider }),
        await call(method, "/api/prototypes/proto9xxxxxx/public"),
        await call(method, "/api/prototypes/Not-An-Id/public"),
      ]) {
        expect(answer).toEqual(refusal(404, "prototype-not-found"));
      }
      expect(await call(method, at, { as: null })).toEqual(
        refusal(401, "unauthenticated"),
      );
      expect(
        await call(method, at, { origin: "https://elsewhere.example" }),
      ).toEqual(refusal(403, "cross-origin"));
      expect(await store.prototypes.findById(id)).toEqual(before);
    },
  );

  test("is made public nowhere that public links are switched off, where one that was is told to be private and can be made so for good", async () => {
    const { call, seeded, store } = setup({
      publicLinks: false,
      makePublic: {
        execute: async () => ({ ok: false, error: "public-links-off" }),
      },
    });
    await seeded();
    const id = unwrap(parsePrototypeId(prototypeId));

    expect(await call("PUT", `${prototype}/public`)).toEqual(
      refusal(403, "public-links-off"),
    );
    await store.prototypes.open(id, unwrap(parseEmail(owner)), {
      kind: "anyone",
      since: new Date(now),
    });
    expect((await call("GET", prototype)).body.public).toBe(false);
    expect((await call("DELETE", `${prototype}/public`)).status).toBe(204);
    expect((await store.prototypes.findById(id))?.openTo).toEqual({
      kind: "invited",
    });
  });

  test("is told with nothing of the client a version was published through", async () => {
    const { call, seeded, store } = setup();
    await seeded();
    const id = unwrap(parsePrototypeId(prototypeId));
    const agent = {
      person: unwrap(parseEmail(owner)),
      client: unwrap(parseClientId("https://agent.example/client.json")),
      grant: unwrap(parseGrantId("approval-1")),
      scopes: new Set<AgentScope>(["publish"]),
    };
    store.upload(id, page);
    await publishVersion({
      ...store,
      clock: { now: () => new Date(now) },
    }).execute({
      actor: unwrap(allowed(agent, "publish")),
      prototypeId: id,
      files: [page],
    });

    const { body } = await call("GET", prototype);

    expect(body.versions).toEqual([
      { number: 1, createdAt: now, files: 1, size: 120 },
    ]);
  });

  test("is told with the versions it keeps: a publication past as many as the limits say drops the oldest", async () => {
    const { call, seeded, upload } = setup();
    await seeded();
    for (let made = 0; made <= LIMITS.versionsPerPrototype; made += 1) {
      const own = { ...page, hash: made.toString(16).padStart(64, "0") };
      upload(unwrap(parsePrototypeId(prototypeId)), own);
      await call("POST", `${prototype}/versions`, { body: { files: [own] } });
    }

    const { body } = await call("GET", prototype);

    expect(body.versions).toHaveLength(LIMITS.versionsPerPrototype);
    expect(body.versions.at(0)).toMatchObject({
      number: LIMITS.versionsPerPrototype + 1,
    });
    expect(body.versions.at(-1)).toMatchObject({ number: 2 });
  });

  test("answers a use case refusal with its status", async () => {
    const { call, seeded } = setup();
    await seeded();

    expect(await call("GET", prototype, { as: viewer })).toEqual(
      refusal(404, "prototype-not-found"),
    );
  });

  test("answers an id no prototype can have as a missing prototype", async () => {
    const { call } = setup();

    expect(await call("GET", "/api/prototypes/Not-An-Id")).toEqual(
      refusal(404, "prototype-not-found"),
    );
  });
});

describe("deleting a prototype", () => {
  const prototype = `/api/prototypes/${prototypeId}`;

  test("deletes a prototype, which its space lists no more", async () => {
    const { call, seeded } = setup();
    await seeded();

    const deleted = await call("DELETE", prototype);

    expect(deleted).toEqual({
      status: 204,
      type: null,
      cache: "no-store",
      body: undefined,
    });
    expect((await call("GET", `/api/spaces/${slug}/prototypes`)).body).toEqual({
      prototypes: [],
    });
  });

  test("answers a use case refusal with its status, and deletes nothing", async () => {
    const { call, seeded } = setup();
    await seeded();

    expect(await call("DELETE", prototype, { as: viewer })).toEqual(
      refusal(404, "prototype-not-found"),
    );
    expect(
      (await call("GET", `/api/spaces/${slug}/prototypes`)).body,
    ).toMatchObject({ prototypes: [{ id: prototypeId }] });
  });

  test("answers an id no prototype can have as a missing prototype", async () => {
    const { call } = setup();

    expect(await call("DELETE", "/api/prototypes/Not-An-Id")).toEqual(
      refusal(404, "prototype-not-found"),
    );
  });
});

describe("deleting a space", () => {
  const space = `/api/spaces/${slug}`;

  test("deletes a space, which its owner lists no more", async () => {
    const { call, seeded } = setup();
    await seeded();

    const deleted = await call("DELETE", space);

    expect(deleted).toEqual({
      status: 204,
      type: null,
      cache: "no-store",
      body: undefined,
    });
    expect((await call("GET", "/api/spaces")).body).toEqual({ spaces: [] });
  });

  test("answers a use case refusal with its status, and deletes nothing", async () => {
    const { call, seeded } = setup();
    await seeded();

    expect(await call("DELETE", space, { as: viewer })).toEqual(
      refusal(404, "space-not-found"),
    );
    expect((await call("GET", "/api/spaces")).body).toMatchObject({
      spaces: [{ slug }],
    });
  });

  test("answers a slug no space can have as a missing space", async () => {
    const { call } = setup();

    expect(await call("DELETE", "/api/spaces/Not-A-Slug")).toEqual(
      refusal(404, "space-not-found"),
    );
  });
});

describe("versions", () => {
  const versions = `/api/prototypes/${prototypeId}/versions`;

  test("tells what to upload, refuses to publish before it is, then publishes", async () => {
    const { call, seeded, upload } = setup();
    await seeded();
    const body = { files: [page] };
    const content = { hash: page.hash, size: page.size };

    const prepared = await call("POST", `${versions}/prepare`, { body });
    const early = await call("POST", versions, { body });
    upload(unwrap(parsePrototypeId(prototypeId)), content);
    const published = await call("POST", versions, { body });

    expect(prepared).toEqual({
      status: 200,
      type: "application/json",
      cache: "no-store",
      body: {
        missing: [
          {
            ...content,
            upload: {
              url: `memory:${prototypeId}/${page.hash}/${page.size}`,
              method: "PUT",
              headers: {},
            },
          },
        ],
      },
    });
    expect(early).toEqual(refusal(409, "files-missing"));
    expect(published).toEqual({
      status: 200,
      type: "application/json",
      cache: "no-store",
      body: {
        prototype: prototypeId,
        number: 1,
        createdAt: now,
        files: [page],
      },
    });
  });

  test.each([
    ["", "publish"],
    ["/prepare", "prepare"],
  ])(
    "answers an id no prototype can have as a missing prototype, to %s",
    async (suffix) => {
      const { call } = setup();

      expect(
        await call("POST", `/api/prototypes/Not-An-Id/versions${suffix}`, {
          body: { files: [page] },
        }),
      ).toEqual(refusal(404, "prototype-not-found"));
    },
  );

  test.each([[""], ["/prepare"]])(
    "refuses a body of another shape on versions%s",
    async (suffix) => {
      const { call, seeded } = setup();
      await seeded();

      expect(
        await call("POST", `${versions}${suffix}`, { body: { files: [{}] } }),
      ).toEqual(refusal(400, "invalid-request"));
    },
  );

  test.each([[""], ["/prepare"]])(
    "answers a use case refusal with its status on versions%s",
    async (suffix) => {
      const { call, seeded } = setup();
      await seeded();

      expect(
        await call("POST", `${versions}${suffix}`, {
          body: { files: [{ ...page, path: "about.html" }] },
        }),
      ).toEqual(refusal(422, "missing-entry-page"));
    },
  );
});
