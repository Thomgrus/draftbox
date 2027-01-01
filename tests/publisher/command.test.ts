import { chmod, truncate, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { describe, expect, onTestFinished, test } from "vitest";
import { LIMITS } from "../../src/domain/limits.ts";
import { command } from "../../src/publisher/command.ts";
import { setup, VERSIONS } from "../browser/owner-browser.ts";
import { folderOf } from "./folder.ts";

const TICKET = "t".repeat(43);

type Deps = Parameters<typeof command>[0];

// A stopwatch that no time goes by on.
const stopwatch = { elapsed: () => 0 };

// Runs the command on a folder, with what stands for the application and
// its storage.
async function run(folder: string, deps: Partial<Deps> = {}) {
  const { fetch, versions } = await setup();
  const ended = await command({
    args: [VERSIONS, folder],
    ticket: TICKET,
    fetch,
    signal: new AbortController().signal,
    wait: async () => {},
    stopwatch,
    ...deps,
  });
  return { ...ended, versions: await versions() };
}

const site = () => folderOf({ "index.html": "<h1>Hero</h1>" });
const refusing = (status: number, code: string) => async () =>
  Response.json({ status, code }, { status });

// An application that takes every file, and answers a publication so.
const publishing =
  (answer: typeof fetch): typeof fetch =>
  async (address, init) =>
    String(address).endsWith("/prepare")
      ? Response.json({ missing: [] })
      : answer(address, init);

test("publishes a folder with the ticket, and says what it left out", async () => {
  const { fetch, versions } = await setup();
  const tickets: unknown[] = [];

  const ended = await command({
    args: [VERSIONS, await folderOf({ "index.html": "", ".env": "SECRET=1" })],
    ticket: TICKET,
    async fetch(address, init) {
      if (address === VERSIONS) {
        tickets.push(new Headers(init?.headers).get("authorization"));
      }
      return fetch(address, init);
    },
    signal: new AbortController().signal,
    wait: async () => {},
    stopwatch,
  });

  expect(ended).toEqual({
    status: 0,
    said: [
      "Published: the address of the prototype now shows these files.",
      "Left out, as hidden or as links that lead out of the folder: .env (1 in all).",
    ],
  });
  expect(tickets).toEqual([`Bearer ${TICKET}`]);
  expect(await versions()).toEqual([{ number: 1, files: 1, size: 0 }]);
});

test("names ten of the files it left out, and tells how many there are", async () => {
  const names = Array.from({ length: 12 }, (_, n) => `.${n}`);
  const folder = await folderOf({
    "index.html": "",
    ...Object.fromEntries(names.map((name) => [name, ""])),
  });

  const { said } = await run(folder);

  expect(said).toHaveLength(2);
  expect(said[1]).toMatch(/: \.\d+(, \.\d+){9} \(12 in all\)\.$/);
});

test.each([
  ["nothing", { args: [] }],
  ["no folder", { args: [VERSIONS] }],
  ["a folder of no name, as an empty variable gives", { args: [VERSIONS, ""] }],
  ["the parts of a path with spaces", { args: [VERSIONS, "my", "site"] }],
  ["no ticket", { ticket: undefined }],
  ["an empty ticket", { ticket: "" }],
])(
  "asks nothing when it is given %s, and says what it takes",
  async (_, given) => {
    const { status, said } = await run(await site(), {
      fetch: () => Promise.reject(new Error("asked")),
      ...given,
    });

    expect(status).toBe(2);
    expect(said).toEqual([
      "Nothing was published. This takes the address that publish_folder gave, then the folder to publish, in quotes when its path has a space, and the ticket in DRAFTBOX_TICKET.",
    ]);
  },
);

test("says when the folder is none, or cannot be read whole", async () => {
  const folder = await folderOf({ "index.html": "", "closed/a.txt": "" });
  const missing = join(folder, "missing");
  const closed = join(folder, "closed");
  await chmod(closed, 0);
  onTestFinished(() => chmod(closed, 0o700));

  expect(await run(missing)).toMatchObject({
    status: 2,
    said: [
      `Nothing was published: ${missing} is no folder that can be read whole (ENOENT).`,
    ],
  });
  expect(await run(folder)).toMatchObject({
    status: 2,
    said: [
      `Nothing was published: ${folder} is no folder that can be read whole (EACCES).`,
    ],
  });
});

// What a model reads when the files are to change, word for word: it goes
// by this alone.
test("refuses the files that make no version before it asks anything, and says what to do", async () => {
  const heavy = async (sizes: readonly number[]) => {
    const folder = await folderOf({ "index.html": "" });
    for (const [n, size] of sizes.entries()) {
      const at = join(folder, `${n}.bin`);
      await writeFile(at, "");
      await truncate(at, size);
    }
    return folder;
  };
  const many = Array.from({ length: LIMITS.filesPerVersion }, (_, n) => [
    `${n}.txt`,
    "",
  ]);
  const folders = {
    many: await folderOf({ "index.html": "", ...Object.fromEntries(many) }),
    large: await heavy([LIMITS.fileSize + 1]),
    heavy: await heavy(Array.from({ length: 6 }, () => LIMITS.fileSize)),
    path: await folderOf({ "index.html": "", "what?.html": "" }),
    twice: await folderOf({
      "index.html": "",
      "caf\u00e9.html": "",
      "cafe\u0301.html": "",
    }),
    entry: await folderOf({ "home.html": "" }),
  };

  const told: Record<string, readonly string[]> = {};
  for (const [name, folder] of Object.entries(folders)) {
    const { status, said } = await run(folder, {
      fetch: () => Promise.reject(new Error("asked")),
    });
    expect(status).toBe(3);
    told[name] = said;
  }

  expect(told).toMatchInlineSnapshot(`
    {
      "entry": [
        "Nothing was published: the folder has no index.html, the page that the address of the prototype shows. Give the folder that holds it.",
      ],
      "heavy": [
        "Nothing was published: the files take more than 20 MiB together, the most that a version takes. Make them smaller or leave some out.",
      ],
      "large": [
        "Nothing was published: a file is over 4 MiB, the most that one takes. Make it smaller or leave it out.",
      ],
      "many": [
        "Nothing was published: the folder has more than 200 files, the most that a version has, or too many folders, links and hidden files to go through. Give the folder of the built site, not the one of its sources.",
      ],
      "path": [
        "Nothing was published: the path of a file has a backslash, ?, #, % or a control character, or over 512 characters. Rename it, and what links to it.",
      ],
      "twice": [
        "Nothing was published: two files have the same name but for how its accents are encoded, and one address. Rename one of them.",
      ],
    }
  `);
});

test("says what became of a publication that did not go to its end, and what to do", async () => {
  const stopped = new AbortController();
  stopped.abort();
  const locked = await site();
  await chmod(join(locked, "index.html"), 0);
  const { fetch } = await setup();
  const cases: Record<string, Partial<Deps>> = {
    over: { fetch: refusing(401, "unauthenticated") },
    gone: { fetch: refusing(404, "prototype-not-found") },
    removing: { fetch: refusing(409, "removal-under-way") },
    failed: { fetch: refusing(500, "internal-error") },
    unknown: { fetch: publishing(refusing(500, "internal-error")) },
    unreadable: { args: [VERSIONS, locked] },
    cancelled: { signal: stopped.signal },
    unsent: {
      fetch: async (address, init) =>
        String(address).startsWith("/api/")
          ? fetch(address, init)
          : new Response(null, { status: 503 }),
    },
  };

  const told: Record<string, unknown> = {};
  for (const [name, deps] of Object.entries(cases)) {
    const { status, said, versions } = await run(await site(), deps);
    expect(versions).toEqual([]);
    told[name] = { status, said };
  }
  expect(told).toMatchInlineSnapshot(`
    {
      "cancelled": {
        "said": [
          "Nothing was published: this was stopped before.",
        ],
        "status": 1,
      },
      "failed": {
        "said": [
          "Nothing was published: draftbox did not answer, or not as expected. Run this again in a minute and, if this comes back, tell the person.",
        ],
        "status": 1,
      },
      "gone": {
        "said": [
          "Nothing was published: the person does not own this prototype any more. Look for it with view_space.",
        ],
        "status": 4,
      },
      "over": {
        "said": [
          "Nothing was published: the ticket is over, or the prototype or what the person allowed is gone. Ask for another with publish_folder.",
        ],
        "status": 4,
      },
      "removing": {
        "said": [
          "Nothing was published: draftbox is still removing an old copy of one of these files. Run this again in a minute.",
        ],
        "status": 1,
      },
      "unknown": {
        "said": [
          "draftbox did not say whether it published these files. Look at the latest version with view_prototype before running this again.",
        ],
        "status": 5,
      },
      "unreadable": {
        "said": [
          "Nothing was published: a file could not be read, or changed meanwhile. Run this again once nothing writes to the folder.",
        ],
        "status": 1,
      },
      "unsent": {
        "said": [
          "Nothing was published: the storage of draftbox did not take a file. Run this again in a minute and, if this comes back, tell the person: this machine may not reach that storage.",
        ],
        "status": 1,
      },
    }
  `);
});

test("says why a request got no answer, by the name of the error and with no address", async () => {
  const refused = Object.assign(new Error("at https://storage.example/a"), {
    code: "ECONNREFUSED",
  });
  const lost: typeof fetch = async () => {
    throw new TypeError("fetch failed", { cause: refused });
  };
  const nameless: typeof fetch = async () => {
    throw new TypeError("fetch failed");
  };
  let asked = 0;

  const unreachable = await run(await site(), { fetch: lost });
  const unsaid = await run(await site(), { fetch: nameless });
  const again = await run(await site(), {
    fetch: publishing(async (address, init) => {
      asked += 1;
      return asked === 1 ? lost(address, init) : Response.json({ number: 1 });
    }),
  });

  expect(unreachable.status).toBe(1);
  expect(unreachable.said).toEqual([
    expect.stringMatching(/^Nothing was published: draftbox did not answer/),
    "A request got no answer: ECONNREFUSED. Behind a proxy, or with a certificate that only the system knows, a recent Node needs NODE_USE_ENV_PROXY=1 or NODE_USE_SYSTEM_CA=1.",
  ]);
  expect(unsaid).toMatchObject({ status: 1, said: [expect.anything()] });
  expect(unsaid.said).toHaveLength(1);
  // What went wrong on the way does not matter once it is published.
  expect(again).toMatchObject({
    status: 0,
    said: ["Published: the address of the prototype now shows these files."],
  });
});

const TOO_OFTEN = "too-many-calls";
const hurried = (wait: string) =>
  new Response(JSON.stringify({ status: 429, code: TOO_OFTEN }), {
    status: 429,
    headers: { "retry-after": wait },
  });
// As anything but the application refuses one, with a body of its own.
const hurriedElsewhere = (wait: string, body: string | null = null) =>
  new Response(body, { status: 429, headers: { "retry-after": wait } });
const OWN_CALLS =
  "A request was refused for coming too often: all that this application does for this person counts together.";
const CALLS_ELSEWHERE =
  "A request was refused for coming too often, and not by draftbox itself: by its storage, or by something between it and this machine.";

test("waits for as long as it is told when it calls too often, on each call, and then publishes", async () => {
  const { fetch } = await setup();
  const refused = new Set<unknown>();
  const waits: number[] = [];

  const ended = await run(await site(), {
    // Each call is refused once.
    async fetch(address, init) {
      if (refused.has(address)) return fetch(address, init);
      refused.add(address);
      return hurried("42");
    },
    async wait(milliseconds) {
      waits.push(milliseconds);
    },
  });

  expect(ended).toMatchObject({
    status: 0,
    said: ["Published: the address of the prototype now shows these files."],
  });
  // To prepare, to send the one file to the storage, and to publish.
  expect(waits).toEqual([42_000, 42_000, 42_000]);
});

// A time that goes by as it is waited for: waits that begin together end
// together.
function passing() {
  let now = 0;
  const waits: number[] = [];
  return {
    waits,
    stopwatch: { elapsed: () => now },
    async wait(milliseconds: number) {
      waits.push(milliseconds);
      const end = now + milliseconds;
      await setImmediate();
      now = Math.max(now, end);
    },
  };
}

test("waits for files that are refused together as long as for one, and then publishes", async () => {
  const { fetch, versions } = await setup();
  const refused = new Set<unknown>();
  const { waits, ...time } = passing();
  const folder = await folderOf({
    "index.html": "",
    "a.css": "a",
    "b.css": "b",
    "c.css": "c",
  });

  const ended = await run(folder, {
    ...time,
    // The storage refuses each file once.
    async fetch(address, init) {
      if (String(address).startsWith("/api/") || refused.has(address)) {
        return fetch(address, init);
      }
      refused.add(address);
      return hurriedElsewhere("300");
    },
  });

  expect(waits).toEqual([300_000, 300_000, 300_000, 300_000]);
  expect(ended).toMatchObject({ status: 0 });
  expect(await versions()).toMatchObject([{ files: 4 }]);
});

// As the script waits: a wait that is stopped rejects.
const stoppable = (stopping: AbortController): Deps["wait"] =>
  async function wait(milliseconds, given) {
    if (milliseconds !== 42_000) return;
    stopping.abort();
    given?.throwIfAborted();
  };

test.each([
  ["prepare", "/prepare"],
  ["publish", VERSIONS],
])(
  "publishes nothing once it is stopped while it waits to %s",
  async (_, end) => {
    const { fetch, versions } = await setup();
    const stopping = new AbortController();
    let refused = 0;

    const { status, said } = await run(await site(), {
      async fetch(address, init) {
        if (!String(address).endsWith(end)) return fetch(address, init);
        refused += 1;
        return refused === 1 ? hurried("42") : fetch(address, init);
      },
      signal: stopping.signal,
      wait: stoppable(stopping),
    });

    expect({ status, said }).toEqual({
      status: 1,
      said: ["Nothing was published: this was stopped before."],
    });
    expect(refused).toBe(1);
    expect(await versions()).toEqual([]);
  },
);

test("does not say that nothing was published when it is stopped while it waits, once a publication got no answer", async () => {
  const stopping = new AbortController();
  let asked = 0;

  const ended = await run(await site(), {
    fetch: publishing(async () => {
      asked += 1;
      return asked === 1 ? Response.json({}, { status: 500 }) : hurried("42");
    }),
    signal: stopping.signal,
    wait: stoppable(stopping),
  });

  expect(ended).toMatchObject({ status: 5 });
  expect(asked).toBe(2);
});

test("says that it published when it is stopped before the application answers so", async () => {
  const { fetch, versions } = await setup();
  const stopping = new AbortController();

  const { status, said } = await run(await site(), {
    async fetch(address, init) {
      if (address === VERSIONS) stopping.abort();
      return fetch(address, init);
    },
    signal: stopping.signal,
  });

  expect(stopping.signal.aborted).toBe(true);
  expect({ status, said }).toEqual({
    status: 0,
    said: ["Published: the address of the prototype now shows these files."],
  });
  expect(await versions()).toHaveLength(1);
});

test("waits no longer for a file once another one ended the publication", async () => {
  const { fetch } = await setup();
  const given: (AbortSignal | null)[] = [];
  let sent = 0;

  const ended = await run(await folderOf({ "index.html": "", "a.css": "a" }), {
    async fetch(address, init) {
      if (String(address).startsWith("/api/")) return fetch(address, init);
      sent += 1;
      return sent === 1 ? hurried("42") : new Response(null, { status: 500 });
    },
    wait(_, signal) {
      given.push(signal);
      return new Promise(() => {});
    },
  });

  expect(ended).toMatchObject({ status: 1 });
  expect(given.map((signal) => signal?.aborted)).toEqual([true]);
});

test("blames the storage, and not its own calls, when it is the storage that they come too often for", async () => {
  const { fetch } = await setup();
  const waits: number[] = [];

  const ended = await run(await site(), {
    fetch: async (address, init) =>
      String(address).startsWith("/api/")
        ? fetch(address, init)
        : hurriedElsewhere("42", "<Error><Code>SlowDown</Code></Error>"),
    async wait(milliseconds) {
      waits.push(milliseconds);
    },
  });

  expect(waits).toEqual([42_000]);
  expect(ended).toMatchObject({
    status: 1,
    said: [
      expect.stringMatching(
        /^Nothing was published: the storage of draftbox did not take a file/,
      ),
      CALLS_ELSEWHERE,
    ],
  });
});

test("says so when it is still refused once it waited, with nothing published", async () => {
  const always: typeof fetch = async () => hurried("60");
  const waits: number[] = [];
  const wait = async (milliseconds: number) => {
    waits.push(milliseconds);
  };

  const preparing = await run(await site(), { fetch: always, wait });
  const publishes = await run(await site(), {
    fetch: publishing(always),
    wait,
  });

  expect(waits).toEqual([60_000, 60_000]);
  expect([preparing, publishes]).toEqual(
    [1, 2].map(() => ({
      status: 1,
      versions: [],
      said: [
        "Nothing was published: draftbox did not answer, or not as expected. Run this again in a minute and, if this comes back, tell the person.",
        OWN_CALLS,
      ],
    })),
  );
});

test("does not blame its calls for what goes wrong once it waited", async () => {
  let asked = 0;

  const ended = await run(await site(), {
    async fetch() {
      asked += 1;
      return asked === 1 ? hurried("42") : refusing(500, "internal-error")();
    },
  });

  expect(asked).toBe(2);
  expect(ended).toMatchObject({
    status: 1,
    said: [
      expect.stringMatching(/^Nothing was published: draftbox did not answer/),
    ],
  });
});

describe("what refuses a call for coming too often in front of the application", () => {
  test.each([
    ["no body", null],
    ["a page", "<h1>429 Too Many Requests</h1>"],
    ["a code of its own", '{"code":"rate-limited"}'],
  ])("is told from it, with %s", async (_, body) => {
    const waits: number[] = [];
    const always: typeof fetch = async () => hurriedElsewhere("42", body);
    const wait = async (milliseconds: number) => {
      waits.push(milliseconds);
    };

    const preparing = await run(await site(), { fetch: always, wait });

    expect(waits).toEqual([42_000]);
    expect(preparing).toMatchObject({
      status: 1,
      said: [
        expect.stringMatching(
          /^Nothing was published: draftbox did not answer/,
        ),
        CALLS_ELSEWHERE,
      ],
    });
    // It may have passed the publication on.
    expect(
      await run(await site(), { fetch: publishing(always) }),
    ).toMatchObject({
      status: 5,
      said: [
        expect.stringMatching(/^draftbox did not say whether it published/),
        CALLS_ELSEWHERE,
      ],
    });
  });

  test("does not matter once it is published", async () => {
    const { fetch } = await setup();
    let refused = 0;

    const ended = await run(await site(), {
      async fetch(address, init) {
        if (address !== VERSIONS || refused === 2) return fetch(address, init);
        refused += 1;
        return hurriedElsewhere("42");
      },
    });

    expect(refused).toBe(2);
    expect(ended).toMatchObject({
      status: 0,
      said: ["Published: the address of the prototype now shows these files."],
    });
  });

  test("does not hold it past the time of its ticket, a quarter of an hour, however many times it is asked", async () => {
    const { waits, ...time } = passing();

    await run(await site(), {
      ...time,
      fetch: publishing(async () => hurriedElsewhere("400")),
    });

    // Told to wait each of the three times that it asks to publish.
    expect(waits.filter((wait) => wait === 400_000)).toHaveLength(2);
  });
});

// It may have published: asking again is for what knows that.
test("does not take another answer that says how long to wait for a refusal", async () => {
  const waits: number[] = [];

  const ended = await run(await site(), {
    fetch: publishing(async () =>
      Response.json({}, { status: 503, headers: { "retry-after": "42" } }),
    ),
    async wait(milliseconds) {
      waits.push(milliseconds);
    },
  });

  expect(ended).toMatchObject({ status: 5 });
  expect(waits).not.toContain(42_000);
});

test.each([
  ["no time", ""],
  ["a date", "Sun, 01 Mar 2026 12:00:00 GMT"],
  ["a time that its ticket would not outlast", "900"],
])("does not wait when it is refused with %s", async (_, told) => {
  const waits: number[] = [];

  const ended = await run(await site(), {
    fetch: async () => hurried(told),
    async wait(milliseconds) {
      waits.push(milliseconds);
    },
  });

  expect(ended).toMatchObject({
    status: 1,
    said: [expect.anything(), OWN_CALLS],
  });
  expect(waits).toEqual([]);
});
