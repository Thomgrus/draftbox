import { createHash } from "node:crypto";
import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { httpApi } from "../../src/adapters/http/api.ts";
import { versionsApiPath } from "../../src/adapters/http/ui/routes.ts";
import { createPrototype } from "../../src/application/create-prototype.ts";
import { createSpace } from "../../src/application/create-space.ts";
import { deletePrototype } from "../../src/application/delete-prototype.ts";
import { deleteSpace } from "../../src/application/delete-space.ts";
import { grantAccess } from "../../src/application/grant-access.ts";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import { prepareVersion } from "../../src/application/prepare-version.ts";
import { publishVersion } from "../../src/application/publish-version.ts";
import { revokeAccess } from "../../src/application/revoke-access.ts";
import { viewPrototype } from "../../src/application/view-prototype.ts";
import { viewSpace } from "../../src/application/view-space.ts";
import { REFUSALS } from "../../src/browser/contract.ts";
import {
  type Outcome,
  type Progress,
  publish,
  textOf,
} from "../../src/browser/publication.ts";
import type { SiteFile } from "../../src/browser/site.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { LIMITS } from "../../src/domain/limits.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import { parseSpaceSlug } from "../../src/domain/space.ts";
import { parseManifest } from "../../src/domain/version.ts";
import { inMemoryStore } from "../application/in-memory-store.ts";
import { signIn } from "../signed-in.ts";
import { unwrap } from "../unwrap.ts";

const ORIGIN = "https://draftbox.example";
const owner = unwrap(parseEmail("owner@example.com"));
const prototypeId = unwrap(parsePrototypeId("proto1xxxxxx"));
const VERSIONS = versionsApiPath(prototypeId);

const file = (path: string, text: string): SiteFile => ({
  path,
  bytes: new Blob([text]),
});
const INDEX = file("index.html", "<h1>Hero</h1>");
const STYLE = file("css/style.css", "h1 { color: teal; }");
const hashOf = (text: string) =>
  createHash("sha256").update(text).digest("hex");

type Asked = {
  readonly address: string;
  readonly method: string | undefined;
  readonly type: string | null;
  readonly credentials: string | undefined;
};

// What a browser does of a request, but for the ones a test answers
// itself: undefined leaves the request to the browser.
type Answer = (
  address: string,
  init: RequestInit,
) => Promise<Response | undefined> | Response | undefined;

// The API of the application on a store in memory, with one prototype of
// owner, and what stands for the browser of owner: its fetch sends the
// session to the API as a page of the application does, and sends the
// rest to the storage of the store.
async function setup(answer: Answer = () => undefined) {
  const store = inMemoryStore();
  const clock = { now: () => new Date("2026-03-01T00:00:00.000Z") };
  const ids = {
    spaceSlug: () => unwrap(parseSpaceSlug("space1xxxxxx")),
    prototypeId: () => prototypeId,
  };
  const session = signIn(store, clock);
  const view = viewPrototype(store);
  const api = httpApi({
    resolveSession: session.resolveSession,
    closeSession: session.closeSession,
    origin: ORIGIN,
    report: () => {},
    createSpace: createSpace({
      ...store,
      ids,
      clock,
      creators: { includes: () => true },
    }),
    listMySpaces: listMySpaces(store),
    createPrototype: createPrototype({ ...store, ids, clock }),
    deletePrototype: deletePrototype({ ...store, clock }),
    deleteSpace: deleteSpace({ ...store, clock }),
    viewSpace: viewSpace(store),
    viewPrototype: view,
    grantAccess: grantAccess(store),
    revokeAccess: revokeAccess(store),
    prepareVersion: prepareVersion({ ...store, clock }),
    publishVersion: publishVersion({ ...store, clock }),
  });
  const cookie = await session.cookie(owner);
  const asked: Asked[] = [];
  const browser: typeof fetch = async (input, init = {}) => {
    const address = String(input);
    asked.push({
      address,
      method: init.method,
      type: new Headers(init.headers).get("content-type"),
      credentials: init.credentials,
    });
    // A request that is given up fails, as a browser has it.
    init.signal?.throwIfAborted();
    const answered = await answer(address, init);
    if (answered !== undefined) return answered;
    if (address.startsWith("/api/")) {
      return api(
        new Request(`${ORIGIN}${address}`, {
          ...init,
          headers: { ...init.headers, cookie, origin: ORIGIN },
        }),
      );
    }
    const bytes = await new Response(init.body).bytes();
    const taken = await store.send(
      { url: address, method: "PUT", headers: {} },
      bytes,
    );
    return new Response(null, { status: taken ? 200 : 412 });
  };
  const call = (path: string, body: unknown) =>
    browser(path, { method: "POST", body: JSON.stringify(body) });
  await call("/api/spaces", { name: "Clients" });
  await call("/api/spaces/space1xxxxxx/prototypes", { label: "Hero" });
  asked.length = 0;

  const told: Progress[] = [];
  const cancelling = new AbortController();
  return {
    store,
    asked,
    told,
    cancel: () => cancelling.abort(),
    publish: (site: readonly SiteFile[], versions = VERSIONS) =>
      publish(site, {
        fetch: browser,
        versions,
        signal: cancelling.signal,
        tell: (progress) => told.push(progress),
      }),
    async versions() {
      const viewed = await view.execute({ actor: owner, prototypeId });
      return unwrap(viewed).versions.map(({ number, files, size }) => ({
        number,
        files,
        size,
      }));
    },
  };
}

const PREPARE = { address: `${VERSIONS}/prepare`, method: "POST" };
const PUBLISH = { address: VERSIONS, method: "POST" };
const UPLOAD = { method: "PUT" };
const toStorage = (asked: readonly Asked[]) =>
  asked.filter(({ address }) => !address.startsWith("/api/"));

describe("publishing a site", () => {
  test("reads the files, sends each content the application misses to where it says, then publishes, and tells where it is all along", async () => {
    const { publish, versions, asked, told } = await setup();

    const outcome = await publish([INDEX, STYLE]);

    expect(outcome).toEqual({ kind: "published" });
    expect(await versions()).toEqual([{ number: 1, files: 2, size: 32 }]);
    expect(told).toEqual([
      { phase: "reading", done: 0, total: 2 },
      { phase: "reading", done: 1, total: 2 },
      { phase: "reading", done: 2, total: 2 },
      { phase: "sending", done: 0, total: 2 },
      { phase: "sending", done: 1, total: 2 },
      { phase: "sending", done: 2, total: 2 },
      { phase: "publishing" },
    ]);
    expect(asked).toMatchObject([PREPARE, UPLOAD, UPLOAD, PUBLISH]);
  });

  test("asks the API in JSON, and sends a content as the application says, without the session", async () => {
    const sent: RequestInit[] = [];
    const { publish, asked } = await setup((address, init) => {
      if (!address.startsWith("/api/")) sent.push(init);
      if (!address.endsWith("/prepare")) return Response.json({});
      return Response.json({
        missing: [
          {
            hash: hashOf("<h1>Hero</h1>"),
            size: 13,
            upload: {
              url: "https://storage.example/bucket/content",
              method: "PATCH",
              headers: { "x-check": "sum", "x-times": 3 },
            },
          },
        ],
      });
    });

    await publish([INDEX]);

    expect(asked).toEqual([
      { ...PREPARE, type: "application/json", credentials: undefined },
      {
        address: "https://storage.example/bucket/content",
        method: "PATCH",
        type: null,
        credentials: "omit",
      },
      { ...PUBLISH, type: "application/json", credentials: undefined },
    ]);
    expect([...new Headers(sent[0]?.headers)]).toEqual([
      ["x-check", "sum"],
      ["x-times", "3"],
    ]);
    expect(await new Response(sent[0]?.body).text()).toBe("<h1>Hero</h1>");
  });

  test("sends again nothing the application already has: the same site makes no new version, and a changed file is the only one sent", async () => {
    const { publish, versions, asked } = await setup();
    await publish([INDEX, STYLE]);
    asked.length = 0;

    const same = await publish([INDEX, STYLE]);
    const after = [...asked];
    asked.length = 0;
    const changed = await publish([INDEX, file("css/style.css", "h1 {}")]);

    expect(same).toEqual({ kind: "published" });
    expect(after).toMatchObject([PREPARE, PUBLISH]);
    expect(changed).toEqual({ kind: "published" });
    expect(asked).toMatchObject([PREPARE, UPLOAD, PUBLISH]);
    expect(await versions()).toEqual([
      { number: 2, files: 2, size: 18 },
      { number: 1, files: 2, size: 32 },
    ]);
  });

  test("sends once a content that several files share", async () => {
    const { publish, versions, asked } = await setup();

    const outcome = await publish([
      INDEX,
      file("a.css", "h1 {}"),
      file("b/a.css", "h1 {}"),
    ]);

    expect(outcome).toEqual({ kind: "published" });
    expect(toStorage(asked)).toHaveLength(2);
    expect(await versions()).toEqual([{ number: 1, files: 3, size: 23 }]);
  });

  test("reads and sends a few at a time, and all of them", async () => {
    let inFlight = 0;
    let most = 0;
    const { publish, versions, told } = await setup(async (address) => {
      if (address.startsWith("/api/")) return undefined;
      inFlight += 1;
      most = Math.max(most, inFlight);
      // Long enough for every request of a batch to be under way.
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      return undefined;
    });
    const site = [
      INDEX,
      ...Array.from({ length: 9 }, (_, n) => file(`${n}.txt`, `file ${n}`)),
    ];

    const outcome = await publish(site);

    expect(outcome).toEqual({ kind: "published" });
    expect(most).toBe(4);
    expect(await versions()).toMatchObject([{ number: 1, files: 10 }]);
    expect(told.filter(({ phase }) => phase === "reading")).toHaveLength(11);
    expect(told.at(-2)).toEqual({ phase: "sending", done: 10, total: 10 });
  });
});

describe("a site the application would refuse", () => {
  const large = new Blob([new Uint8Array(LIMITS.fileSize)]);
  const SITES = {
    "missing-entry-page": [STYLE],
    "too-many-files": [
      INDEX,
      ...Array.from({ length: LIMITS.filesPerVersion }, (_, n) =>
        file(`${n}.txt`, ""),
      ),
    ],
    "file-too-large": [
      INDEX,
      { path: "video.mp4", bytes: new Blob([large, "x"]) },
    ],
    "version-too-large": [
      INDEX,
      ...Array.from(
        { length: LIMITS.versionSize / LIMITS.fileSize },
        (_, n) => ({ path: `${n}.bin`, bytes: large }),
      ),
    ],
    "invalid-prototype-file-path": [INDEX, file("why?.html", "")],
    "duplicate-file-path": [INDEX, file("a.css", "1"), file("a.css", "2")],
  } as const;

  test.each(Object.entries(SITES))(
    "is refused as the application would, %s, before anything is read or asked",
    async (why, site) => {
      const { publish, versions, asked, told } = await setup();

      const outcome = await publish(site);

      expect(outcome).toEqual({ kind: "refused", why });
      expect(told).toEqual([]);
      expect(asked).toEqual([]);
      expect(await versions()).toEqual([]);
      // The application's own word on the same files.
      const entries = site.map(({ path, bytes }) => ({
        path,
        hash: "a".repeat(64),
        size: bytes.size,
      }));
      expect(parseManifest(entries)).toEqual({ ok: false, error: why });
    },
  );

  // Names that collide, that an address cannot hold, or that leave no
  // entry page, among names that do none of it.
  const path = fc.oneof(
    fc.constantFrom("index.html", "a.css", "b/c.js", "why?.html", "a//b", ""),
    fc.string({ unit: "grapheme", maxLength: 6 }),
  );
  const sites = fc.array(
    fc.record({ path, text: fc.string({ maxLength: 4 }) }),
    { maxLength: 6 },
  );

  test("whatever the files: a site is published when the application takes its manifest, and refused for the application's own reason when it does not", async () => {
    await fc.assert(
      fc.asyncProperty(sites, async (files) => {
        const { publish, versions, asked } = await setup();
        const verdict = parseManifest(
          files.map(({ path, text }) => ({
            path,
            hash: hashOf(text),
            size: Buffer.byteLength(text),
          })),
        );

        const outcome = await publish(
          files.map(({ path, text }) => file(path, text)),
        );

        if (verdict.ok) {
          expect(outcome).toEqual({ kind: "published" });
          expect(await versions()).toMatchObject([{ files: files.length }]);
        } else {
          expect(outcome).toEqual({ kind: "refused", why: verdict.error });
          expect(asked).toEqual([]);
        }
      }),
      { numRuns: 50 },
    );
  });
});

describe("what the application refuses", () => {
  test("is told as it is when whoever publishes can set it right: signed out, or a prototype that is gone", async () => {
    const signedOut = await setup((address) =>
      address.startsWith("/api/")
        ? Response.json(
            { status: 401, code: "unauthenticated" },
            { status: 401 },
          )
        : undefined,
    );
    const gone = await setup();

    const refused = [
      await signedOut.publish([INDEX]),
      await gone.publish(
        [INDEX],
        versionsApiPath(unwrap(parsePrototypeId("proto9xxxxxx"))),
      ),
    ];

    expect(refused).toEqual([
      { kind: "refused", why: "unauthenticated" },
      { kind: "refused", why: "prototype-not-found" },
    ]);
    expect(signedOut.asked).toMatchObject([PREPARE]);
    expect(gone.asked).toHaveLength(1);
  });

  test("is told when it comes at the publication, with the contents sent", async () => {
    const { publish, asked } = await setup((address) =>
      address === VERSIONS
        ? Response.json(
            { status: 404, code: "prototype-not-found" },
            { status: 404 },
          )
        : undefined,
    );

    const outcome = await publish([INDEX]);

    expect(outcome).toEqual({ kind: "refused", why: "prototype-not-found" });
    expect(asked).toMatchObject([PREPARE, UPLOAD, PUBLISH]);
  });

  test.each([
    [
      "a refusal nobody can set right",
      () =>
        Response.json({ status: 403, code: "cross-origin" }, { status: 403 }),
    ],
    [
      "a refusal that names no reason",
      () => Response.json({}, { status: 500 }),
    ],
    [
      "an answer that is not of the API",
      () => new Response("<h1>Bad gateway</h1>", { status: 502 }),
    ],
    ["no answer", () => Promise.reject(new TypeError("fetch failed"))],
  ])(
    "fails on %s, at the first question or at the publication",
    async (_, answer) => {
      const atFirst = await setup((address) =>
        address.endsWith("/prepare") ? answer() : undefined,
      );
      const atLast = await setup((address) =>
        address === VERSIONS ? answer() : undefined,
      );

      const outcomes = [
        await atFirst.publish([INDEX]),
        await atLast.publish([INDEX]),
      ];

      expect(outcomes).toEqual([{ kind: "failed" }, { kind: "failed" }]);
      expect(atFirst.asked).toMatchObject([PREPARE]);
      expect(await atLast.versions()).toEqual([]);
    },
  );
});

describe("a content the application found and no longer finds", () => {
  test("is asked about again and sent: the version is published", async () => {
    let lost = false;
    const { publish, versions, asked, store } = await setup(async (address) => {
      // Gone between the question and the publication, once.
      if (address === VERSIONS && !lost) {
        lost = true;
        await store.files.removeAll(prototypeId);
      }
      return undefined;
    });

    const outcome = await publish([INDEX]);

    expect(outcome).toEqual({ kind: "published" });
    expect(asked).toMatchObject([
      PREPARE,
      UPLOAD,
      PUBLISH,
      PREPARE,
      UPLOAD,
      PUBLISH,
    ]);
    expect(await versions()).toEqual([{ number: 1, files: 1, size: 13 }]);
  });

  test("is not asked about for ever: the publication fails the third time", async () => {
    const { publish, versions, asked, store } = await setup(async (address) => {
      if (address === VERSIONS) await store.files.removeAll(prototypeId);
      return undefined;
    });

    const outcome = await publish([INDEX]);

    expect(outcome).toEqual({ kind: "failed" });
    expect(asked.filter(({ address }) => address === VERSIONS)).toHaveLength(3);
    expect(asked).toHaveLength(9);
    expect(await versions()).toEqual([]);
  });
});

describe("what the storage answers", () => {
  test("ends the publication when it does not take a content: nothing is published", async () => {
    const { publish, versions, asked } = await setup((address) =>
      address.startsWith("/api/")
        ? undefined
        : new Response(null, { status: 400 }),
    );

    const outcome = await publish([INDEX, STYLE]);

    expect(outcome).toEqual({ kind: "failed" });
    expect(asked.filter(({ address }) => address === VERSIONS)).toEqual([]);
    expect(await versions()).toEqual([]);
  });

  test("does not end it when a content is there already, which another publication sent meanwhile", async () => {
    const { publish, versions, store } = await setup(async (address, init) => {
      if (address.startsWith("/api/")) return undefined;
      const bytes = await new Response(init.body).bytes();
      await store.send({ url: address, method: "PUT", headers: {} }, bytes);
      return undefined;
    });

    const outcome = await publish([INDEX]);

    expect(outcome).toEqual({ kind: "published" });
    expect(await versions()).toEqual([{ number: 1, files: 1, size: 13 }]);
  });
});

describe("an answer of the API that is not understood", () => {
  const upload = { url: "memory:x", method: "PUT", headers: {} };
  test.each([
    ["a content nobody has", { hash: "f".repeat(64), upload }],
    [
      "no address",
      { hash: hashOf("<h1>Hero</h1>"), upload: { ...upload, url: 5 } },
    ],
    [
      "no method",
      { hash: hashOf("<h1>Hero</h1>"), upload: { ...upload, method: null } },
    ],
    ["no way to send", { hash: hashOf("<h1>Hero</h1>") }],
    ["nothing", null],
  ])("fails the publication with nothing sent: %s", async (_, missing) => {
    const { publish, asked } = await setup((address) =>
      address.endsWith("/prepare")
        ? Response.json({ missing: [missing] })
        : undefined,
    );

    const outcome = await publish([INDEX]);

    expect(outcome).toEqual({ kind: "failed" });
    expect(asked).toMatchObject([PREPARE]);
  });

  test("leaves it to the publication when it tells of nothing missing", async () => {
    const { publish, asked } = await setup((address) =>
      address.endsWith("/prepare") ? Response.json({}) : undefined,
    );

    const outcome = await publish([INDEX]);

    // Asked three times, and three times the content was not there.
    expect(outcome).toEqual({ kind: "failed" });
    expect(toStorage(asked)).toEqual([]);
    expect(asked).toHaveLength(6);
  });
});

describe("cancelling", () => {
  const site = [
    INDEX,
    ...Array.from({ length: 7 }, (_, n) => file(`${n}.txt`, `file ${n}`)),
  ];

  test("while the files are read: those being read are, no more is, and nothing is asked", async () => {
    const { publish, cancel, told, asked } = await setup();
    const reading = publish(site);
    cancel();

    expect(await reading).toEqual({ kind: "cancelled" });
    expect(told.at(-1)).toEqual({ phase: "reading", done: 4, total: 8 });
    expect(asked).toEqual([]);
  });

  test("while the application is asked what is missing: the question is given up, and nothing is sent", async () => {
    const { publish, cancel, asked } = await setup(async (address, init) => {
      if (!address.endsWith("/prepare")) return undefined;
      // Answered late, unless given up first.
      await new Promise((resolve) => {
        init.signal?.addEventListener("abort", resolve);
        setTimeout(resolve, 100);
      });
      init.signal?.throwIfAborted();
      return undefined;
    });
    const asking = publish([INDEX]);
    await expect.poll(() => asked.length).toBe(1);
    cancel();

    expect(await asking).toEqual({ kind: "cancelled" });
    expect(asked).toMatchObject([PREPARE]);
  });

  test("while the contents are sent: the requests are given up, and nothing is published", async () => {
    const waiting = Promise.withResolvers<undefined>();
    const { publish, cancel, versions, asked } = await setup((address) =>
      address.startsWith("/api/") ? undefined : waiting.promise,
    );
    const sending = publish(site);
    await expect.poll(() => toStorage(asked).length).toBe(4);
    cancel();
    waiting.reject(new DOMException("given up", "AbortError"));

    expect(await sending).toEqual({ kind: "cancelled" });
    expect(asked).toHaveLength(5);
    expect(await versions()).toEqual([]);
  });

  test("once every content is sent: the publication is not asked for", async () => {
    const { publish, cancel, versions, asked, told } = await setup();
    told.push = (progress) => {
      if (progress.phase === "sending" && progress.done === 8) cancel();
      return 0;
    };

    expect(await publish(site)).toEqual({ kind: "cancelled" });
    expect(asked.filter(({ address }) => address === VERSIONS)).toEqual([]);
    expect(await versions()).toEqual([]);
  });

  test("once the publication is asked for: too late, the version is published and said to be", async () => {
    const { publish, cancel, versions, told } = await setup();
    told.push = (progress) => {
      if (progress.phase === "publishing") cancel();
      return 0;
    };

    expect(await publish([INDEX])).toEqual({ kind: "published" });
    expect(await versions()).toEqual([{ number: 1, files: 1, size: 13 }]);
  });
});

describe("the text that tells of an outcome", () => {
  test("is the reason of a refusal, and the outcome itself otherwise", () => {
    const outcomes: readonly Outcome[] = [
      { kind: "published" },
      { kind: "cancelled" },
      { kind: "failed" },
      ...REFUSALS.map((why) => ({ kind: "refused", why }) as const),
    ];

    expect(outcomes.map(textOf)).toEqual([
      "published",
      "cancelled",
      "failed",
      "too-many-files",
      "file-too-large",
      "version-too-large",
      "invalid-prototype-file-path",
      "duplicate-file-path",
      "missing-entry-page",
      "prototype-not-found",
      "unauthenticated",
    ]);
  });
});
