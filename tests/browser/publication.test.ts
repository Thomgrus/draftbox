import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { REFUSALS } from "../../src/browser/contract.ts";
import {
  type Outcome,
  publish,
  textOf,
} from "../../src/browser/publication.ts";
import { LIMITS } from "../../src/domain/limits.ts";
import { parseManifest } from "../../src/domain/version.ts";
import {
  type Api,
  type Asked,
  file,
  hashOf,
  INDEX,
  PROTOTYPE,
  STYLE,
  setup,
  VERSIONS,
} from "./owner-browser.ts";

const PREPARE = { address: `${VERSIONS}/prepare`, method: "POST" };
const PUBLISH = { address: VERSIONS, method: "POST" };
const UPLOAD = { method: "PUT" };
const toStorage = (asked: readonly Asked[]) =>
  asked.filter(({ address }) => !address.startsWith("/api/"));

describe("publishing a site", () => {
  test("reads the files, sends each content the application misses to where it says, then publishes, and tells where it is all along", async () => {
    const { publish, versions, asked, told } = await setup();

    const outcome = await publish([INDEX, STYLE]);

    expect(outcome).toEqual({ kind: "published", number: 1 });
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
      if (!address.endsWith("/prepare")) return Response.json({ number: 1 });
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

  test("tells the application who asks, when it is given that, and the storage nothing of it", async () => {
    const sent: [string, string | null][] = [];
    const { fetch } = await setup((address, init) => {
      sent.push([address, new Headers(init.headers).get("authorization")]);
      return undefined;
    });

    const outcome = await publish([INDEX], {
      fetch,
      versions: VERSIONS,
      headers: { authorization: "Bearer ticket" },
      signal: new AbortController().signal,
      tell: () => {},
      wait: async () => {},
    });

    expect(outcome).toEqual({ kind: "published", number: 1 });
    expect(sent.slice(-3)).toEqual([
      [`${VERSIONS}/prepare`, "Bearer ticket"],
      [expect.stringMatching(/^memory:/), null],
      [VERSIONS, "Bearer ticket"],
    ]);
  });

  test("sends again nothing the application already has: the same site makes no new version, and a changed file is the only one sent", async () => {
    const { publish, versions, asked } = await setup();
    await publish([INDEX, STYLE]);
    asked.length = 0;

    const same = await publish([INDEX, STYLE]);
    const after = [...asked];
    asked.length = 0;
    const changed = await publish([INDEX, file("css/style.css", "h1 {}")]);

    expect(same).toEqual({ kind: "published", number: 1 });
    expect(after).toMatchObject([PREPARE, PUBLISH]);
    expect(changed).toEqual({ kind: "published", number: 2 });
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

    expect(outcome).toEqual({ kind: "published", number: 1 });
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

    expect(outcome).toEqual({ kind: "published", number: 1 });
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
          expect(outcome).toEqual({ kind: "published", number: 1 });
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
      await gone.publish([INDEX], VERSIONS.replace("proto1", "proto9")),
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
      "an error of the application",
      () =>
        Response.json({ status: 500, code: "internal-error" }, { status: 500 }),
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
    "fails on %s at the first question, and knows nothing of the publication on it there, asked three times with a longer wait each time",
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

      expect(outcomes).toEqual([{ kind: "failed" }, { kind: "unknown" }]);
      expect(atFirst.asked).toMatchObject([PREPARE]);
      expect(atFirst.waited).toEqual([]);
      expect(atLast.asked).toMatchObject([
        PREPARE,
        UPLOAD,
        PUBLISH,
        PUBLISH,
        PUBLISH,
      ]);
      expect(atLast.waited).toEqual([1000, 3000]);
    },
  );

  test.each([
    ["cross-origin", 403],
    ["invalid-request", 400],
    ["not-found", 404],
    ["request-too-large", 413],
    ["too-many-calls", 429],
    ["invalid-content-hash", 422],
    ["invalid-file-size", 422],
  ])(
    "fails at once on %s at the publication, which the application takes no further: nothing is published, and it is not asked again",
    async (code, status) => {
      const { publish, asked, versions } = await setup((address) =>
        address === VERSIONS
          ? Response.json({ status, code }, { status })
          : undefined,
      );

      expect(await publish([INDEX])).toEqual({ kind: "failed" });
      expect(asked).toMatchObject([PREPARE, UPLOAD, PUBLISH]);
      expect(await versions()).toEqual([]);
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
        await store.files.removeAll(PROTOTYPE);
      }
      return undefined;
    });

    const outcome = await publish([INDEX]);

    expect(outcome).toEqual({ kind: "published", number: 1 });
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
      if (address === VERSIONS) await store.files.removeAll(PROTOTYPE);
      return undefined;
    });

    const outcome = await publish([INDEX]);

    expect(outcome).toEqual({ kind: "failed" });
    expect(asked.filter(({ address }) => address === VERSIONS)).toHaveLength(3);
    expect(asked).toHaveLength(9);
    expect(await versions()).toEqual([]);
  });
});

// A request that ends only when it is given up, as a browser has it.
const untilGivenUp = (init: RequestInit) =>
  new Promise<never>((_, reject) => {
    init.signal?.addEventListener("abort", () =>
      reject(new DOMException("given up", "AbortError")),
    );
  });

describe("what the storage answers", () => {
  test("ends the publication when it does not take a content: nothing is published", async () => {
    const { publish, versions, asked } = await setup((address) =>
      address.startsWith("/api/")
        ? undefined
        : new Response(null, { status: 400 }),
    );

    const outcome = await publish([INDEX, STYLE]);

    expect(outcome).toEqual({ kind: "unsent" });
    expect(asked.filter(({ address }) => address === VERSIONS)).toEqual([]);
    expect(await versions()).toEqual([]);
  });

  test("ends it when it gives no answer", async () => {
    const { publish, versions } = await setup((address) => {
      if (!address.startsWith("/api/")) throw new TypeError("Failed to fetch");
      return undefined;
    });

    expect(await publish([INDEX])).toEqual({ kind: "unsent" });
    expect(await versions()).toEqual([]);
  });

  test("is not blamed for a file that changed since it was read, whose request fails", async () => {
    let changed = false;
    const page = new Blob(["<h1>Hero</h1>"]);
    const bytes = Object.assign(page.slice(), {
      arrayBuffer: () =>
        changed
          ? Promise.reject(new Error("NotReadableError"))
          : page.arrayBuffer(),
    });
    const { publish, versions } = await setup((address) => {
      if (address.startsWith("/api/")) return undefined;
      changed = true;
      throw new TypeError("Failed to fetch");
    });

    const outcome = await publish([{ path: "index.html", bytes }]);

    expect(outcome).toEqual({ kind: "unreadable" });
    expect(await versions()).toEqual([]);
  });

  test("ends it at the first content it does not take: those on their way with it are given up, no other is sent, and nothing more is told", async () => {
    let first = true;
    let givenUp = 0;
    const { publish, asked, told } = await setup((address, init) => {
      if (address.startsWith("/api/")) return undefined;
      if (first) {
        first = false;
        return new Response(null, { status: 403 });
      }
      return untilGivenUp(init).finally(() => {
        givenUp += 1;
      });
    });
    const site = [
      INDEX,
      ...Array.from({ length: 7 }, (_, n) => file(`${n}.txt`, `file ${n}`)),
    ];

    const outcome = await publish(site);

    expect(outcome).toEqual({ kind: "unsent" });
    expect(toStorage(asked)).toHaveLength(4);
    await expect.poll(() => givenUp).toBe(3);
    expect(told.at(-1)).toEqual({ phase: "sending", done: 0, total: 8 });
  });

  test("does not end it when a content is there already, which another publication sent meanwhile", async () => {
    const { publish, versions, store } = await setup(async (address, init) => {
      if (address.startsWith("/api/")) return undefined;
      const bytes = await new Response(init.body).bytes();
      await store.send({ url: address, method: "PUT", headers: {} }, bytes);
      return undefined;
    });

    const outcome = await publish([INDEX]);

    expect(outcome).toEqual({ kind: "published", number: 1 });
    expect(await versions()).toEqual([{ number: 1, files: 1, size: 13 }]);
  });
});

describe("a storage that was busy with a content that is sent", () => {
  // Answers so to that many uploads, and takes none of them.
  const busy = (times: number) => {
    let left = times;
    return (address: string) => {
      if (address.startsWith("/api/") || left === 0) return undefined;
      left -= 1;
      return new Response(null, { status: 409 });
    };
  };

  test("is sent it again after a wait: the version is published", async () => {
    const { publish, versions, asked, waited } = await setup(busy(1));

    expect(await publish([INDEX])).toEqual({ kind: "published", number: 1 });
    expect(toStorage(asked)).toHaveLength(2);
    expect(waited).toEqual([2000]);
    expect(await versions()).toEqual([{ number: 1, files: 1, size: 13 }]);
  });

  test("is not sent it for ever: the third time, the content is said not to be sent, and nothing is published", async () => {
    const { publish, versions, asked, waited } = await setup(busy(9));

    expect(await publish([INDEX])).toEqual({ kind: "unsent" });
    expect(toStorage(asked)).toHaveLength(3);
    expect(waited).toEqual([2000, 2000]);
    expect(await versions()).toEqual([]);
  });

  test("is not what ends a publication whose content it then took and lost", async () => {
    const once = busy(1);
    const { publish, waited, store } = await setup(async (address) => {
      if (address === VERSIONS) await store.files.removeAll(PROTOTYPE);
      return once(address);
    });

    expect(await publish([INDEX])).toEqual({ kind: "failed" });
    expect(waited).toEqual([2000]);
  });

  test("is not waited for once the publication is cancelled", async () => {
    const browser = await setup(busy(9), () => new Promise(() => {}));
    const { publish, cancel, asked, waited } = browser;
    const waiting = publish([INDEX]);
    await expect.poll(() => waited).toEqual([2000]);
    cancel();

    expect(await waiting).toEqual({ kind: "cancelled" });
    expect(toStorage(asked)).toHaveLength(1);
  });
});

describe("a publication whose answer is lost", () => {
  // The application publishes, and its answer never comes, or comes as
  // what stands before it writes it: so many times.
  const losing = (times: number, lost: () => Response) => {
    let left = times;
    return async (address: string, init: RequestInit, api: Api) => {
      if (address !== VERSIONS || left === 0) return undefined;
      left -= 1;
      await api(address, init);
      return lost();
    };
  };
  const dropped = () => {
    throw new TypeError("Failed to fetch");
  };
  const garbled = () => new Response("<h1>Bad Gateway</h1>", { status: 502 });
  const unnumbered = () => Response.json({ number: "1" });
  const unnamed = () => Response.json({ status: 500 }, { status: 500 });

  test.each([
    ["never comes", dropped],
    ["is no JSON", garbled],
    ["names nothing the script knows", unnamed],
    ["names no version", unnumbered],
  ])(
    "is asked for again when it %s: the version is published once, and said to be",
    async (_, lost) => {
      const { publish, versions, asked } = await setup(losing(2, lost));

      const outcome = await publish([INDEX]);

      expect(outcome).toEqual({ kind: "published", number: 1 });
      expect(asked).toMatchObject([PREPARE, UPLOAD, PUBLISH, PUBLISH, PUBLISH]);
      expect(await versions()).toEqual([{ number: 1, files: 1, size: 13 }]);
    },
  );

  test("is not asked for for ever: the third time, nothing is known of the publication, and nothing is said of the version, which is published", async () => {
    const { publish, versions, asked } = await setup(losing(9, dropped));

    const outcome = await publish([INDEX]);

    expect(outcome).toEqual({ kind: "unknown" });
    expect(asked).toMatchObject([PREPARE, UPLOAD, PUBLISH, PUBLISH, PUBLISH]);
    expect(await versions()).toEqual([{ number: 1, files: 1, size: 13 }]);
  });

  test.each([
    ["found again", 1, { kind: "published", number: 1 }],
    ["lost for good", 9, { kind: "unknown" }],
  ])(
    "is never said to be cancelled, when cancelling is asked meanwhile: %s",
    async (_, times, outcome) => {
      const { publish, cancel, versions, told } = await setup(
        losing(times, dropped),
      );
      told.push = (progress) => {
        if (progress.phase === "publishing") cancel();
        return 0;
      };

      expect(await publish([INDEX])).toEqual(outcome);
      expect(await versions()).toEqual([{ number: 1, files: 1, size: 13 }]);
    },
  );
});

describe("a publication whose answer was lost once", () => {
  const SITE = [INDEX, STYLE];
  const missing = () =>
    Response.json({ status: 409, code: "files-missing" }, { status: 409 });

  // The application publishes and its answer is lost; asked again, it
  // says that contents are missing, which are then gone. What is asked
  // from then on is left to each test.
  const lostThenMissing = async (
    after: (
      address: string,
      init: RequestInit,
    ) => Promise<Response | undefined> | Response | undefined,
  ) => {
    let asks = 0;
    const browser = await setup(async (address, init, api) => {
      if (address === VERSIONS) asks += 1;
      if (address === VERSIONS && asks === 1) {
        await api(address, init);
        throw new TypeError("Failed to fetch");
      }
      if (address === VERSIONS && asks === 2) {
        await browser.store.files.removeAll(PROTOTYPE);
        return missing();
      }
      return asks < 2 ? undefined : after(address, init);
    });
    return browser;
  };
  const PUBLISHED = [{ number: 1, files: 2, size: 32 }];

  test("is unknown, and not cancelled, when cancelling ends what comes after", async () => {
    const { publish, cancel, versions } = await lostThenMissing(
      (address, init) => {
        if (address.startsWith("/api/")) return undefined;
        cancel();
        return untilGivenUp(init);
      },
    );

    expect(await publish(SITE)).toEqual({ kind: "unknown" });
    expect(await versions()).toEqual(PUBLISHED);
  });

  test("is unknown, and not unsent, when the storage then takes no content", async () => {
    const { publish, versions } = await lostThenMissing((address) =>
      address.startsWith("/api/")
        ? undefined
        : new Response(null, { status: 403 }),
    );

    expect(await publish(SITE)).toEqual({ kind: "unknown" });
    expect(await versions()).toEqual(PUBLISHED);
  });

  test("is unknown, and not failed, when the application then gives no answer", async () => {
    const { publish, versions } = await lostThenMissing((address) => {
      if (address.endsWith("/prepare")) throw new TypeError("Failed to fetch");
      return undefined;
    });

    expect(await publish(SITE)).toEqual({ kind: "unknown" });
    expect(await versions()).toEqual(PUBLISHED);
  });

  test("is unknown, and no refusal, when the session is then over", async () => {
    let asks = 0;
    const { publish, versions } = await setup(async (address, init, api) => {
      if (address !== VERSIONS) return undefined;
      asks += 1;
      if (asks > 1) {
        return Response.json(
          { status: 401, code: "unauthenticated" },
          { status: 401 },
        );
      }
      await api(address, init);
      throw new TypeError("Failed to fetch");
    });

    expect(await publish(SITE)).toEqual({ kind: "unknown" });
    expect(await versions()).toEqual(PUBLISHED);
  });

  test("is published when what comes after publishes", async () => {
    const { publish, versions, asked } = await lostThenMissing(() => undefined);

    expect(await publish(SITE)).toEqual({ kind: "published", number: 1 });
    expect(asked).toMatchObject([
      PREPARE,
      UPLOAD,
      UPLOAD,
      PUBLISH,
      PUBLISH,
      PREPARE,
      UPLOAD,
      UPLOAD,
      PUBLISH,
    ]);
    expect(await versions()).toEqual(PUBLISHED);
  });
});

describe("an application that is removing a content the version needs", () => {
  test("is waited for, and says so, then asked again: the version is published once the removal is over", async () => {
    const browser = await setup(undefined, async (milliseconds) => {
      if (milliseconds === 2000) await browser.removed();
    });
    const { publish, versions, asked, waited, told } = browser;
    await browser.removing([INDEX]);

    const outcome = await publish([INDEX, STYLE]);

    expect(outcome).toEqual({ kind: "published", number: 1 });
    expect(waited).toEqual([1000, 2000]);
    expect(asked).toMatchObject([
      PREPARE,
      PREPARE,
      PREPARE,
      UPLOAD,
      UPLOAD,
      PUBLISH,
    ]);
    expect(told.slice(3, 6)).toEqual([
      { phase: "waiting" },
      { phase: "waiting" },
      { phase: "sending", done: 0, total: 2 },
    ]);
    expect(await versions()).toEqual([{ number: 1, files: 2, size: 32 }]);
  });

  test("is not waited for for ever: a quarter of a minute, a longer wait each time, then the publication ends as one to try again later, with nothing published", async () => {
    const browser = await setup();
    const { publish, versions, asked, waited } = browser;
    await browser.removing([INDEX]);

    const outcome = await publish([INDEX]);

    expect(outcome).toEqual({ kind: "removing" });
    expect(waited).toEqual([1000, 2000, 4000, 8000]);
    expect(asked).toMatchObject([PREPARE, PREPARE, PREPARE, PREPARE, PREPARE]);
    expect(await versions()).toEqual([]);
  });

  test("is waited for a quarter of a minute in all for one publication, however many times its contents are asked about", async () => {
    let lost = false;
    const browser = await setup(
      async (address) => {
        // Removing the content again once it is sent, the first time.
        if (address === VERSIONS && !lost) {
          lost = true;
          await browser.removing([INDEX]);
        }
        return undefined;
      },
      async (milliseconds) => {
        if (milliseconds === 4000) await browser.removed();
      },
    );
    const { publish, versions, waited } = browser;
    await browser.removing([INDEX]);

    const outcome = await publish([INDEX]);

    expect(lost).toBe(true);
    expect(outcome).toEqual({ kind: "removing" });
    expect(waited).toEqual([1000, 2000, 4000, 8000]);
    expect(await versions()).toEqual([]);
  });

  test("is not waited for once the publication is cancelled", async () => {
    const browser = await setup(undefined, () => new Promise(() => {}));
    const { publish, cancel, asked, waited } = browser;
    await browser.removing([INDEX]);
    const waiting = publish([INDEX]);
    await expect.poll(() => waited).toEqual([1000]);
    cancel();

    expect(await waiting).toEqual({ kind: "cancelled" });
    expect(asked).toMatchObject([PREPARE]);
  });
});

describe("what cannot go on", () => {
  test("a file that cannot be read, as one that changed since it was chosen, ends the publication as such: nothing is asked, and nothing is told of the files read after it has ended", async () => {
    const { publish, asked, told } = await setup();
    const unreadable = Object.assign(new Blob(["gone"]), {
      arrayBuffer: () => Promise.reject(new Error("NotReadableError")),
    });

    const outcome = await publish([
      { path: "gone.txt", bytes: unreadable },
      INDEX,
      STYLE,
    ]);
    const before = [...told];
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(outcome).toEqual({ kind: "unreadable" });
    expect(before).toEqual([{ phase: "reading", done: 0, total: 3 }]);
    expect(told).toEqual(before);
    expect(asked).toEqual([]);
  });

  test("an application that gives no answer fails it", async () => {
    const { publish, versions } = await setup((address) => {
      if (address.endsWith("/prepare")) throw new TypeError("Failed to fetch");
      return undefined;
    });

    expect(await publish([INDEX])).toEqual({ kind: "failed" });
    expect(await versions()).toEqual([]);
  });

  test("a path that cannot be told fails it, and does not reject", async () => {
    const { publish } = await setup();
    const path = Object.assign(Object("index.html"), {
      isWellFormed: () => {
        throw new TypeError("no such function");
      },
    });

    expect(await publish([{ path, bytes: INDEX.bytes }])).toEqual({
      kind: "failed",
    });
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

  // Files that count how many of them are read.
  function counted() {
    const count = { read: 0 };
    class Counted extends Blob {
      override arrayBuffer() {
        count.read += 1;
        return super.arrayBuffer();
      }
    }
    const files = site.map(({ path, bytes }) => ({
      path,
      bytes: new Counted([bytes]),
    }));
    return { files, count };
  }

  test("before anything: nothing is read, asked or told", async () => {
    const { publish, cancel, told, asked } = await setup();
    const { files, count } = counted();
    cancel();

    expect(await publish(files)).toEqual({ kind: "cancelled" });
    expect(count.read).toBe(0);
    expect(told).toEqual([]);
    expect(asked).toEqual([]);
  });

  test("while the files are read: those being read are, no more is, and nothing is asked or told any more", async () => {
    const { publish, cancel, told, asked } = await setup();
    const { files, count } = counted();
    const reading = publish(files);
    cancel();

    expect(await reading).toEqual({ kind: "cancelled" });
    expect(count.read).toBe(4);
    expect(told).toEqual([{ phase: "reading", done: 0, total: 8 }]);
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
    const { publish, cancel, versions, asked } = await setup((address, init) =>
      address.startsWith("/api/") ? undefined : untilGivenUp(init),
    );
    const sending = publish(site);
    await expect.poll(() => toStorage(asked).length).toBe(4);
    cancel();

    expect(await sending).toEqual({ kind: "cancelled" });
    expect(asked).toHaveLength(5);
    expect(await versions()).toEqual([]);
  });

  test("once every content is sent: the publication is not asked for", async () => {
    const { publish, cancel, versions, asked, told } = await setup();
    told.push = (progress) => {
      const { phase, done } = { done: undefined, ...progress };
      if (phase === "sending" && done === 8) cancel();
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

    expect(await publish([INDEX])).toEqual({ kind: "published", number: 1 });
    expect(await versions()).toEqual([{ number: 1, files: 1, size: 13 }]);
  });
});

describe("the text that tells of an outcome", () => {
  test("is the reason of a refusal, and the outcome itself otherwise", () => {
    const outcomes: readonly Outcome[] = [
      { kind: "published", number: 1 },
      { kind: "cancelled" },
      { kind: "unreadable" },
      { kind: "unsent" },
      { kind: "unknown" },
      { kind: "removing" },
      { kind: "failed" },
      ...REFUSALS.map((why) => ({ kind: "refused", why }) as const),
    ];

    expect(outcomes.map(textOf)).toEqual([
      "published",
      "cancelled",
      "unreadable",
      "unsent",
      "unknown",
      "removing",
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
