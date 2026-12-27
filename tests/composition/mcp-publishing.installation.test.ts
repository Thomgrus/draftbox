import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  test,
  vi,
} from "vitest";
import { MCP_METADATA } from "../../src/adapters/http/authorization-addresses.ts";
import { StorageError, s3FileStore } from "../../src/adapters/s3/file-store.ts";
import type { PrototypeFileStore } from "../../src/application/ports/driven.ts";
import { parseConfig } from "../../src/composition/config.ts";
import { grant } from "../../src/domain/access.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { LIMITS } from "../../src/domain/limits.ts";
import { always, prototypeOf, space } from "../contracts/store.ts";
import { present, unwrap } from "../unwrap.ts";
import {
  APP,
  browser,
  CLIENT,
  owner,
  pool,
  reached,
  serverWith,
  store,
} from "./agent-authorization.ts";
import { environment } from "./installation.ts";
import { agentWith, bearer, call, tokenOf } from "./mcp-client.ts";

// What an agent writes through /mcp, as the client of the library that the
// server is made with sends it: from the application on a server of Node to
// Postgres and a storage, then to the browser of who opens the prototype.

const person = unwrap(parseEmail(owner));
const stranger = unwrap(parseEmail("stranger@example.com"));
const landing = space("k3x9q2m7a1b4");
const clients = space("a1b2c3d4e5f6", "Clients");
const hero = prototypeOf("p1aaaaaaaaaa", landing);
const portal = prototypeOf("p3aaaaaaaaaa", clients, "Portal");

const page = {
  path: "index.html",
  text: '<link rel="stylesheet" href="css/site.css"><h1>Héro 🚀</h1>',
};
const style = { path: "css/site.css", text: "h1 { color: teal }" };
const site = [page, style];

const PATIENCE = 5000;
let files: PrototypeFileStore;
// The storage of the run, asked with a key that it refuses.
let refusing: PrototypeFileStore;

beforeAll(async () => {
  reached.add(new URL(inject("storage").endpoint).origin);
  const env = await environment("https://accounts.example");
  const storeWith = (different: Record<string, string>) =>
    s3FileStore(
      unwrap(parseConfig({ ...env, ...different })).storage,
      PATIENCE,
    );
  files = storeWith({});
  refusing = storeWith({ DRAFTBOX_STORAGE_SECRET_ACCESS_KEY: "other" });
});

const empty = () => pool.query("TRUNCATE spaces CASCADE");
// The other files of this project share the database.
afterAll(empty);

beforeEach(async () => {
  await empty();
  // Whatever a test before published is not there for the next.
  for (const { id } of [hero, portal]) await files.removeAll(id);
  await store.spaces.insert(landing, person, always);
  await store.spaces.insert(clients, stranger, always);
  await store.access.update(clients.slug, (access) =>
    grant(access, stranger, person, { scope: "space" }),
  );
  await store.prototypes.insert(hero, always);
  await store.prototypes.insert(portal, always);
});

// The client of an agent that the person allowed to publish, and no more,
// on an application that keeps files in the storage of the run.
async function publisher(overrides: Parameters<typeof serverWith>[0] = {}) {
  const server = await serverWith({ files, ...overrides });
  const client = await agentWith(await tokenOf(owner, { scope: "publish" }), {
    to: () => server.send,
  });
  const tool = (name: string) => async (args: Record<string, unknown>) => {
    const { content, isError, structuredContent } = await client.callTool({
      name,
      arguments: args,
    });
    return { content, isError, structuredContent };
  };
  const publish = tool("publish_text_files");
  return {
    ...server,
    create: tool("create_prototype"),
    publish: (given: unknown = site, prototype: string = hero.id) =>
      publish({ prototype, files: given }),
  };
}

const refusal = (text: unknown) => ({
  isError: true,
  structuredContent: undefined,
  content: [{ type: "text", text }],
});

// What the owner is served at an address of a prototype, going there with a
// browser that knows neither the application nor the prototype.
async function opened(address: string) {
  const { host, pathname } = new URL(address);
  const { send: ask } = await serverWith({ files });
  let cookie = "";
  async function go(path: string) {
    const answer = await ask("GET", path, {
      host,
      cookie,
      "sec-fetch-mode": "navigate",
      "sec-fetch-dest": "document",
    });
    cookie = [answer.headers["set-cookie"] ?? []]
      .flat()
      .map((one) => one.split(";", 1).join(""))
      .join("; ");
    return answer;
  }
  const left = await go(pathname);
  const someone = browser();
  const sent = await someone.follow(left.location);
  const back = await someone.signIn(sent.location, owner);
  const { location } = await go(back.location.replace(`https://${host}`, ""));
  const { status, headers, body } = await go(new URL(location).pathname);
  return { status, type: headers["content-type"], body };
}

const recent = (id = hero.id) => store.versions.recent(id, 9);

describe("an agent that the person allowed to publish, and no more", () => {
  test("creates a prototype and publishes a site there, which its address serves", async () => {
    const { create, publish, reported } = await publisher();

    const created = await create({ space: landing.slug, name: " Pricing " });
    const [prototype] = (
      await store.prototypes.findBySpace(landing.slug)
    ).filter(({ id }) => id !== hero.id);
    const { id, label, createdAt } = present(prototype);
    const siteUrl = `https://${id}.prototypes.example/`;
    const published = await publish(site, id);

    expect(label).toBe("Pricing");
    expect(created).toMatchObject({
      isError: undefined,
      structuredContent: {
        id,
        name: "Pricing",
        siteUrl,
        createdAt: createdAt.toISOString(),
      },
    });
    expect(published.structuredContent).toEqual({ version: 1, siteUrl });
    expect(await opened(siteUrl)).toEqual({
      status: 200,
      type: "text/html; charset=utf-8",
      body: page.text,
    });
    expect(await opened(`${siteUrl}css/site.css`)).toEqual({
      status: 200,
      type: "text/css; charset=utf-8",
      body: style.text,
    });
    expect(await recent(id)).toMatchObject([
      { number: 1, files: 2, client: CLIENT },
    ]);
    expect(reported).toEqual([]);
  });

  test("makes one version of the same files sent twice, at once or not", async () => {
    const { publish } = await publisher();

    const first = await publish();
    const again = await publish();
    const both = await Promise.all([publish([page]), publish([page])]);

    expect(first.structuredContent).toMatchObject({ version: 1 });
    expect(again).toEqual(first);
    for (const each of both) {
      expect(each.structuredContent).toMatchObject({ version: 2 });
    }
    expect(await recent()).toHaveLength(2);
  });

  test("replaces the whole site with the next version", async () => {
    const { publish } = await publisher();
    await publish();

    const next = { ...page, text: "<h1>Next</h1>" };
    const published = await publish([next]);

    const siteUrl = `https://${hero.id}.prototypes.example/`;
    expect(published.structuredContent).toEqual({ version: 2, siteUrl });
    expect(await opened(siteUrl)).toMatchObject({ body: next.text });
    expect(await opened(`${siteUrl}css/site.css`)).toMatchObject({
      status: 404,
    });
  });

  test("says nothing of a site on the console, in a report or in the name of a route", async () => {
    const said = (["debug", "info", "log", "warn", "error"] as const).map(
      (level) => vi.spyOn(console, level).mockImplementation(() => {}),
    );
    const { publish, reported, routed } = await publisher();
    const failing = await publisher({ files: refusing });

    await publish();
    await failing.publish();

    expect(said.flatMap((spy) => spy.mock.calls)).toEqual([]);
    for (const spy of said) spy.mockRestore();
    expect(reported).toEqual([]);
    // The status of the storage, and nothing else.
    expect(failing.reported).toEqual([new StorageError(403)]);
    expect(new Set([...routed, ...failing.routed])).toEqual(new Set(["/mcp"]));
  });
});

describe("an agent that the person allowed to read alone", () => {
  test("is told so before a tool that writes runs, and what to ask the person for", async () => {
    const token = await tokenOf(owner, { scope: "read" });

    for (const name of ["create_prototype", "publish_text_files"]) {
      const answer = await call(bearer(token), { name });

      expect(answer.status).toBe(403);
      const challenge = String(answer.headers["www-authenticate"]);
      expect(challenge).toMatch(/^Bearer error="insufficient_scope", /);
      expect(challenge).toContain('scope="publish read"');
      expect(challenge).toContain(`resource_metadata="${APP}${MCP_METADATA}"`);
    }
  });
});

describe("what an agent is refused", () => {
  const nothingStored = async () => {
    expect(await recent()).toEqual([]);
    expect(await recent(portal.id)).toEqual([]);
  };

  test("is told alike of a prototype that is not there and of one that is not the person's", async () => {
    const { publish } = await publisher();

    const answers = [
      await publish(site, portal.id),
      await publish(site, "n0n0n0n0n0n0"),
      await publish(site, "../spaces"),
    ];

    for (const answer of answers) {
      expect(answer).toEqual(
        refusal(
          expect.stringMatching(/^The person owns no prototype with this id/),
        ),
      );
      expect(answer).toEqual(answers[0]);
    }
    await nothingStored();
  });

  test("is told alike of a space that is not there and of one that the person only views", async () => {
    const { create } = await publisher();

    const answers = [
      await create({ space: clients.slug, name: "Pricing" }),
      await create({ space: "n0n0n0n0n0n0", name: "Pricing" }),
      await create({ space: "../spaces", name: "Pricing" }),
    ];

    for (const answer of answers) {
      expect(answer).toEqual(
        refusal(
          "Nothing was created: the person owns no space with this slug. There may be none, or it is a space of someone else, where only its owner creates prototypes. Call list_spaces for the slugs of those they own.",
        ),
      );
    }
    expect(await store.prototypes.findBySpace(clients.slug)).toHaveLength(1);
  });

  // What a model reads of each, word for word: it goes by this alone.
  test("is a site that makes no version, with what to do about it", async () => {
    const { publish, reported } = await publisher();
    const text = async (given: unknown) => {
      const { isError, content } = await publish(given);
      expect(isError).toBe(true);
      return content;
    };

    expect({
      path: await text([page, { ...style, path: "../site.css" }]),
      twice: await text([page, page]),
      entry: await text([style]),
      many: await text(
        Array.from({ length: LIMITS.filesPerVersion + 1 }, (_, i) => ({
          path: `${i}.txt`,
          text: "",
        })),
      ),
    }).toMatchInlineSnapshot(`
      {
        "entry": [
          {
            "text": "Nothing was published: no file has the path index.html, the page that the address of the prototype shows. Call again with all the files, and that one among them.",
            "type": "text",
          },
        ],
        "many": [
          {
            "text": "Nothing was published: a version has 200 files at most, of 4 MiB each and 20 MiB together. Call again with fewer or smaller files.",
            "type": "text",
          },
        ],
        "path": [
          {
            "text": "Nothing was published: one of the paths is none that a file can have. A path is relative to the root of the site and goes down only, as css/site.css, in 512 characters at most, in composed Unicode (NFC), with no backslash, ?, #, % or control character, and outside of the folder .draftbox. Call again with all the files.",
            "type": "text",
          },
        ],
        "twice": [
          {
            "text": "Nothing was published: two of the files have the same path. Call again with all the files, each once.",
            "type": "text",
          },
        ],
      }
    `);
    await nothingStored();
    expect(reported).toEqual([]);
  });

  test("is a text with half of a character, which would be published as another", async () => {
    const { publish } = await publisher();

    const { isError, content } = await publish([
      page,
      { path: "a.txt", text: "\ud83d" },
    ]);

    expect(isError).toBe(true);
    expect(JSON.stringify(content)).toContain("lone surrogate");
    await nothingStored();
  });

  test("is a call that is too long, and not one that nearly is", async () => {
    const { publish } = await publisher();
    const of = (length: number) => [{ ...page, text: "a".repeat(length) }];

    expect(await publish(of(1024 * 1024 - 1024))).toMatchObject({
      structuredContent: { version: 1 },
    });
    await expect(publish(of(1024 * 1024))).rejects.toThrow(
      "must not exceed 1048576 bytes",
    );

    expect(await recent()).toHaveLength(1);
  });

  test("is a name that a prototype cannot have, and one prototype too many", async () => {
    const { create } = await publisher();
    const named = await create({ space: landing.slug, name: " " });
    for (let held = 1; held < LIMITS.prototypesPerSpace; held += 1) {
      const id = `z${String(held).padStart(11, "0")}`;
      await store.prototypes.insert(prototypeOf(id, landing), always);
    }

    const more = await create({ space: landing.slug, name: "Pricing" });

    expect([named.content, more.content]).toMatchInlineSnapshot(`
      [
        [
          {
            "text": "Nothing was created: a name has from 1 to 100 characters, on one line. Call again with another name.",
            "type": "text",
          },
        ],
        [
          {
            "text": "Nothing was created: a space holds 100 prototypes at most, and this one does. Tell the person, who can delete one from its page or name another space that they own.",
            "type": "text",
          },
        ],
      ]
    `);
    expect([named.isError, more.isError]).toEqual([true, true]);
    expect(await store.prototypes.findBySpace(landing.slug)).toHaveLength(
      LIMITS.prototypesPerSpace,
    );
  });
});

describe("what goes wrong while an agent writes", () => {
  const AGAIN =
    "draftbox could not answer, through no fault of the call. Try once more in a moment, then tell the person.";

  test.each([
    ["to say what it has", () => refusing],
    // The targets are what lets a content in.
    ["a content", () => ({ ...files, uploadTarget: refusing.uploadTarget })],
  ])(
    "in a storage that refuses %s is reported, publishes nothing, and is over once it works again",
    async (_, failing) => {
      const broken = await publisher({ files: failing() });

      expect(await broken.publish()).toEqual(refusal(AGAIN));

      expect(broken.reported).toEqual([new StorageError(403)]);
      expect(await recent()).toEqual([]);
      const { publish } = await publisher();
      expect(await publish()).toMatchObject({
        structuredContent: { version: 1 },
      });
    },
  );

  test("with a content that never reached the storage, publishes nothing", async () => {
    const { publish, reported } = await publisher({
      files: { ...files, send: async () => {} },
    });

    expect(await publish()).toEqual(
      refusal(
        "Nothing was published: draftbox is still removing an old copy of one of these files. Call again with the same files in a minute and, if this comes back, tell the person to have it published later.",
      ),
    );

    expect(await recent()).toEqual([]);
    expect(reported).toEqual([]);
  });

  test("while a prototype is created tells to look for it first, since another call could make two", async () => {
    const lost = new Error("lost");
    const { create, reported } = await publisher({
      store: {
        prototypes: { ...store.prototypes, insert: () => Promise.reject(lost) },
      },
    });

    expect(await create({ space: landing.slug, name: "Pricing" })).toEqual(
      refusal(
        "draftbox failed, through no fault of the call, and the prototype may have been created or not. Look for it with view_space before calling again.",
      ),
    );
    expect(reported).toEqual([lost]);
  });

  test("with an id that is taken creates nothing, and another call draws another", async () => {
    const { create, reported } = await publisher({
      store: {
        prototypes: {
          ...store.prototypes,
          insert: async () => ({ ok: false, error: "prototype-id-taken" }),
        },
      },
    });

    expect(await create({ space: landing.slug, name: "Pricing" })).toEqual(
      refusal(AGAIN),
    );
    expect(reported).toEqual([]);
  });
});
