import { spawn } from "node:child_process";
import { once } from "node:events";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import {
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  onTestFinished,
  test,
  vi,
} from "vitest";
import { z } from "zod";
import { s3FileStore } from "../../src/adapters/s3/file-store.ts";
import type { PrototypeFileStore } from "../../src/application/ports/driven.ts";
import { parseConfig } from "../../src/composition/config.ts";
import { parseClientId } from "../../src/domain/agent.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { OLDEST_NODE } from "../../src/publisher/contract.ts";
import { always, prototypeOf, space } from "../contracts/store.ts";
import { folderOf, link } from "../publisher/folder.ts";
import { freePort } from "../run-resources.ts";
import { unwrap } from "../unwrap.ts";
import {
  APP,
  browser,
  CLIENT,
  connected,
  kept,
  MCP,
  owner,
  pool,
  reached,
  serverWith,
  store,
  visitor,
} from "./agent-authorization.ts";
import { environment } from "./installation.ts";
import { agentWith, bearer, call, tokenFor, tokenOf } from "./mcp-client.ts";

// How an agent publishes a folder: it asks for the commands through /mcp
// and runs them as they are, in a shell of its own, with the script that
// mise run build makes, against the application on Postgres and a storage.

const person = unwrap(parseEmail(owner));
const stranger = unwrap(parseEmail("stranger@example.com"));
const landing = space("k3x9q2m7a1b4");
const clients = space("a1b2c3d4e5f6", "Clients");
const hero = prototypeOf("p1aaaaaaaaaa", landing);
const pricing = prototypeOf("p2aaaaaaaaaa", landing, "Pricing");
const portal = prototypeOf("p3aaaaaaaaaa", clients, "Portal");
const SCRIPT = "draftbox-publish.mjs";
const PUBLISHED =
  "Published: the address of the prototype now shows these files.\n";
const OVER =
  "Nothing was published: the ticket is over, or the prototype or what the person allowed is gone. Ask for another with publish_folder.\n";

// Every byte there is, which no text holds.
const BYTES = Uint8Array.from({ length: 1024 }, (_, n) => n);
const site = {
  "index.html": '<img src="img/hero.png"><h1>Héro 🚀</h1>',
  "img/hero.png": BYTES,
  "fonts/title.woff2": BYTES.toReversed(),
};

let script: Uint8Array<ArrayBuffer>;
let env: Awaited<ReturnType<typeof environment>>;
let files: PrototypeFileStore;
let refusing: PrototypeFileStore;

beforeAll(async () => {
  reached.add(new URL(inject("storage").endpoint).origin);
  env = await environment("https://accounts.example");
  script = new Uint8Array(
    await readFile(`dist/adapters/http/ui/assets/${SCRIPT}`),
  );
});

beforeEach(async () => {
  const storeWith = (different: Record<string, string>) =>
    s3FileStore(unwrap(parseConfig({ ...env, ...different })).storage, 5000);
  files = storeWith({});
  // The storage of the run, asked with a key that it refuses.
  refusing = storeWith({ DRAFTBOX_STORAGE_SECRET_ACCESS_KEY: "other" });
  await pool.query("TRUNCATE spaces, deleted_prototypes CASCADE");
  for (const { id } of [hero, pricing]) await files.removeAll(id);
  await store.spaces.insert(landing, person, always);
  await store.spaces.insert(clients, stranger, always);
  for (const each of [hero, pricing, portal]) {
    await store.prototypes.insert(each, always);
  }
});

type Asked = {
  readonly method: string;
  readonly url: string;
  readonly headers: Record<string, string>;
  readonly body: string;
};

// What encrypts in front of the application, where the machine of the
// agent reaches it: it passes on each request, once before it is done.
async function inFront(
  { send }: Pick<Awaited<ReturnType<typeof serverWith>>, "send">,
  before: (request: Asked) => Promise<unknown>,
) {
  const asked: Asked[] = [];
  const server = createServer(async (request, response) => {
    const { method = "", url = "" } = request;
    const headers = Object.fromEntries(
      Object.entries(request.headers).map(([name, value]) => [
        name,
        String(value),
      ]),
    );
    const chunks: Uint8Array[] = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    asked.push({ method, url, headers, body });
    await before({ method, url, headers, body });
    const answer = await send(
      method,
      url,
      { ...headers, host: new URL(APP).host },
      body,
    );
    response.writeHead(answer.status, answer.headers);
    response.end(answer.bytes);
  });
  const port = await freePort();
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const close = () => {
    server.closeAllConnections();
    server.close();
  };
  onTestFinished(close);
  return { origin: `http://127.0.0.1:${port}`, asked, close };
}

// Where programs are on the machine of the agent, when mise run
// test:oldest-node tells another Node for it.
const { PATH = "", AGENT_PATH } = process.env;

// What a process of the agent ends with. It is given nothing of the
// environment of the tests but where programs are.
async function run(
  command: string,
  args: readonly string[],
  options: {
    readonly cwd: string;
    readonly env?: Record<string, string>;
    readonly signal?: Promise<unknown>;
  },
) {
  const child = spawn(command, args, {
    cwd: options.cwd,
    env: { PATH: AGENT_PATH ?? PATH, ...options.env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  let error = "";
  child.stdout.on("data", (chunk) => {
    out += chunk;
  });
  child.stderr.on("data", (chunk) => {
    error += chunk;
  });
  void options.signal?.then(() => child.kill("SIGTERM"));
  const [status] = await once(child, "close");
  return { status, out, error };
}

const Commands = z.object({
  download: z.string(),
  publish: z.string(),
  expiresAt: z.iso.datetime(),
  siteUrl: z.string(),
});

// An application, an agent that the person allowed to publish and no more,
// and the machine of that agent.
async function machine(
  overrides: Parameters<typeof serverWith>[0] = {},
  before: (request: Asked) => Promise<unknown> = async () => {},
) {
  const application = await serverWith({
    files,
    assets: new Map([[SCRIPT, script]]),
    ...overrides,
  });
  const front = await inFront(application, before);
  await kept("Grant").upsert(
    "approval-1",
    {
      jti: "approval-1",
      kind: "Grant",
      accountId: owner,
      clientId: CLIENT,
      iat: 1_700_000_000,
      resources: { [MCP]: "publish" },
    },
    3600,
  );
  const cwd = folderOf({});
  const sh = (command: string) =>
    run("sh", ["-c", command.replaceAll(APP, front.origin)], { cwd });
  async function ask(prototype: string = hero.id, token?: string) {
    const client = await agentWith(token ?? tokenFor(owner, ["publish"]), {
      to: () => application.send,
    });
    return client.callTool({
      name: "publish_folder",
      arguments: { prototype },
    });
  }
  return {
    ...application,
    front,
    cwd,
    sh,
    ask,
    // The commands for a prototype, with the script downloaded.
    async given(prototype?: string, token?: string) {
      const { structuredContent } = await ask(prototype, token);
      const commands = Commands.parse(structuredContent);
      const downloaded = await sh(commands.download);
      expect(downloaded).toEqual({ status: 0, out: "", error: "" });
      const [ticket = ""] =
        /(?<=^DRAFTBOX_TICKET=)\S+/.exec(commands.publish) ?? [];
      return {
        ...commands,
        ticket,
        publish: (folder: string) => sh(`${commands.publish} "${folder}"`),
      };
    },
  };
}

const recent = (id = hero.id) => store.versions.recent(id, 9);

// Without it, the tests below would pass on another Node than the one that
// mise run test:oldest-node is for.
test.runIf(AGENT_PATH !== undefined)(
  "the machine of the agent has the first release of the oldest Node",
  async () => {
    expect(await run("node", ["--version"], { cwd: folderOf({}) })).toEqual({
      status: 0,
      out: `v${OLDEST_NODE}.0.0\n`,
      error: "",
    });
  },
);

describe("a folder that an agent publishes with the commands it is given", () => {
  test("is what the address of the prototype serves, byte for byte", async () => {
    const application = await machine();
    const token = await tokenOf(owner, { scope: "publish" });
    const asked = Date.now();

    const { publish, siteUrl, expiresAt } = await application.given(
      hero.id,
      token,
    );
    const published = await publish(folderOf(site));

    expect(published).toEqual({ status: 0, out: PUBLISHED, error: "" });
    expect(siteUrl).toBe(`https://${hero.id}.prototypes.example/`);
    const lasts = new Date(expiresAt).getTime() - asked;
    expect(lasts).toBeGreaterThan(14 * 60_000);
    expect(lasts).toBeLessThan(16 * 60_000);
    const served = await visitor(application, siteUrl);
    expect(await served("")).toMatchObject({
      status: 200,
      type: "text/html; charset=utf-8",
      body: site["index.html"],
    });
    for (const [path, type] of [
      ["img/hero.png", "image/png"],
      ["fonts/title.woff2", "font/woff2"],
    ] as const) {
      const { bytes, ...answer } = await served(path);
      expect(answer).toMatchObject({ status: 200, type });
      expect(new Uint8Array(bytes)).toEqual(site[path]);
    }
    expect(await recent()).toMatchObject([
      { number: 1, files: 3, client: CLIENT },
    ]);
    expect(application.reported).toEqual([]);
  });

  test("goes through nothing that a model or the application reads: not its bytes, only what tells of them", async () => {
    const { front, given, ask } = await machine();
    const { publish } = await given();
    const marked = "what the page says";

    const ended = await publish(folderOf({ "index.html": marked }));

    expect(ended).toEqual({ status: 0, out: PUBLISHED, error: "" });
    const answered = JSON.stringify(await ask());
    for (const read of [...front.asked.map(({ body }) => body), answered]) {
      expect(read).not.toContain(marked);
    }
    expect(front.asked.map(({ method, url }) => `${method} ${url}`)).toEqual([
      `GET /publishing/${SCRIPT}`,
      "POST /publishing/versions/prepare",
      "POST /publishing/versions",
    ]);
  });

  test("is sent without what is hidden and without what links lead to elsewhere", async () => {
    const outside = folderOf({ "key.pem": "a private key" });
    const application = await machine();
    const { publish, siteUrl } = await application.given();

    const { status, out } = await publish(
      folderOf({
        ...site,
        ".env": "SECRET=1",
        ".git/config": "",
        "key.pem": link(join(outside, "key.pem")),
        "home.html": link("index.html"),
      }),
    );

    expect(status).toBe(0);
    const [first, second] = out.split("\n");
    expect(`${first}\n`).toBe(PUBLISHED);
    for (const name of [".env", ".git", "key.pem"]) {
      expect(second).toContain(name);
    }
    expect(second).toContain("(3 in all)");
    const served = await visitor(application, siteUrl);
    expect(await served("home.html")).toMatchObject({
      status: 200,
      body: site["index.html"],
    });
    for (const path of [".env", ".git/config", "key.pem"]) {
      expect(await served(path)).toMatchObject({ status: 404 });
    }
    expect(await recent()).toMatchObject([{ files: 4 }]);
  });

  test("makes one version when it is published twice, and another once it changed, with the same ticket", async () => {
    const { given } = await machine();
    const { publish } = await given();
    const folder = folderOf(site);

    expect(await publish(folder)).toMatchObject({ status: 0 });
    expect(await publish(folder)).toMatchObject({ status: 0 });
    expect(await recent()).toHaveLength(1);
    await rm(join(folder, "fonts"), { recursive: true });
    expect(await publish(folder)).toMatchObject({ status: 0 });

    expect(await recent()).toMatchObject([
      { number: 2, files: 2 },
      { number: 1, files: 3 },
    ]);
  });

  test("may be where the commands run: the script is not published", async () => {
    const { cwd, given } = await machine();
    const { publish } = await given();
    await writeFile(join(cwd, "index.html"), "<h1>Hero</h1>");

    expect(await publish(".")).toMatchObject({ status: 0 });

    expect(await readdir(cwd)).toContain(`.${SCRIPT}`);
    expect(await recent()).toMatchObject([{ files: 1 }]);
  });

  test("is refused before anything is asked when no version can be made of it", async () => {
    const { front, given } = await machine();
    const { publish } = await given();
    front.asked.length = 0;

    const ended = await publish(folderOf({ "home.html": "" }));

    expect(ended).toMatchObject({
      status: 3,
      out: "",
      error: expect.stringContaining("the folder has no index.html"),
    });
    expect(front.asked).toEqual([]);
    expect(await recent()).toEqual([]);
  });
});

describe("a ticket", () => {
  test.each([
    [
      "is over",
      () => pool.query("UPDATE publishing_tickets SET expires_at = now()"),
    ],
    [
      "went with what the person allowed",
      () => store.agentGrants.revoke(person, unwrap(parseClientId(CLIENT))),
    ],
    [
      "went with its prototype",
      () => store.prototypes.delete(hero.id, () => new Date()),
    ],
    [
      "was never given",
      () => pool.query("UPDATE publishing_tickets SET id = repeat('a', 64)"),
    ],
  ])("publishes nothing once it %s, and the script says so", async (_, end) => {
    const { given, reported } = await machine();
    const { publish } = await given();
    await end();

    const ended = await publish(folderOf(site));

    expect(ended).toEqual({ status: 4, out: "", error: OVER });
    expect(await recent()).toEqual([]);
    expect(reported).toEqual([]);
  });

  test("publishes nothing when its prototype is deleted while the files are sent", async () => {
    const { given } = await machine({}, async ({ url }) => {
      if (url === "/publishing/versions") {
        await store.prototypes.delete(hero.id, () => new Date());
      }
    });
    const { publish } = await given();

    expect(await publish(folderOf(site))).toEqual({
      status: 4,
      out: "",
      error: OVER,
    });
    expect(await recent()).toEqual([]);
  });

  test("opens nothing but its own prototype: not another one, not what a session opens, not what the token of the agent does", async () => {
    const { given, send, front, cwd } = await machine();
    const { ticket, publish } = await given();
    const sent = { "content-type": "application/json", origin: APP };
    const body = JSON.stringify({ files: [] });

    for (const { id } of [hero, pricing]) {
      const versions = `/api/prototypes/${id}/versions`;
      for (const headers of [
        bearer(ticket),
        { cookie: `__Host-session=${ticket}` },
      ]) {
        const answer = await send(
          "POST",
          versions,
          { ...sent, ...headers },
          body,
        );
        expect(answer.status).toBe(401);
      }
      expect(
        await run(
          "node",
          [`.${SCRIPT}`, `${front.origin}${versions}`, folderOf(site)],
          { cwd, env: { DRAFTBOX_TICKET: ticket } },
        ),
      ).toMatchObject({ status: 1 });
    }
    expect((await call(bearer(ticket), { to: send })).status).toBe(401);
    expect(await recent()).toEqual([]);
    for (const headers of [
      bearer(ticket),
      { cookie: `__Host-session=${ticket}` },
    ]) {
      await send(
        "POST",
        `/spaces/${landing.slug}/prototypes/${hero.id}/public`,
        { ...sent, ...headers },
        "",
      );
      const asked = await send(
        "PUT",
        `/api/prototypes/${hero.id}/public`,
        { ...sent, ...headers },
        "",
      );
      expect(asked.status).toBe(401);
    }
    expect(await store.prototypes.findById(hero.id)).toEqual(hero);

    expect(await publish(folderOf(site))).toMatchObject({ status: 0 });
    expect(await recent()).toHaveLength(1);
    expect(await recent(pricing.id)).toEqual([]);
  });

  test("is not what a session or a token of the agent is: neither publishes with the script", async () => {
    const { given, front, cwd } = await machine();
    await given();
    const someone = browser();
    const { access_token } = await connected(owner, someone);
    const [, session = ""] =
      /__Host-session=([^;]+)/.exec(someone.cookiesFor("/")) ?? [];
    expect(session).not.toBe("");

    for (const shown of [session, access_token]) {
      expect(
        await run(
          "node",
          [`.${SCRIPT}`, `${front.origin}/publishing/versions`, folderOf(site)],
          { cwd, env: { DRAFTBOX_TICKET: shown } },
        ),
      ).toEqual({ status: 4, out: "", error: OVER });
    }
    expect(await recent()).toEqual([]);
  });

  test("is in no address, no record, no report and no route, and the database has only its SHA-256", async () => {
    const said = (["debug", "info", "log", "warn", "error"] as const).map(
      (level) => vi.spyOn(console, level).mockImplementation(() => {}),
    );
    const lost = new Error("lost");
    const { given, front, reported, routed } = await machine({
      files: { ...files, missing: () => Promise.reject(lost) },
    });
    const { publish, ticket } = await given();

    const ended = await publish(folderOf(site));

    expect(ended).toMatchObject({ status: 1 });
    expect(JSON.stringify(ended)).not.toContain(ticket);
    expect(said.flatMap((spy) => spy.mock.calls)).toEqual([]);
    for (const spy of said) spy.mockRestore();
    expect(reported).toEqual([lost]);
    expect(new Set(routed)).toEqual(
      new Set([
        "/mcp",
        `/publishing/${SCRIPT}`,
        "/publishing/versions/prepare",
      ]),
    );
    expect(front.asked.map(({ url }) => url).join()).not.toContain(ticket);
    const { rows } = await pool.query("SELECT * FROM publishing_tickets");
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain(ticket);
  });
});

describe("what goes wrong while a folder is published", () => {
  test("in a storage that refuses the files is told, publishes nothing, and is over once it works again", async () => {
    let failing = true;
    const { given } = await machine({
      files: {
        ...files,
        uploadTarget: (...content) =>
          (failing ? refusing : files).uploadTarget(...content),
      },
    });
    const { publish } = await given();
    const folder = folderOf(site);

    const ended = await publish(folder);
    expect(ended).toMatchObject({
      status: 1,
      out: "",
      error: expect.stringMatching(
        /^Nothing was published: the storage of draftbox did not take a file/,
      ),
    });
    expect(await recent()).toEqual([]);

    failing = false;
    expect(await publish(folder)).toMatchObject({ status: 0 });
    expect(await recent()).toHaveLength(1);
  });

  test("in a file that changes once it was read is told, and not blamed on the storage", async () => {
    const folder = folderOf(site);
    const { given } = await machine({}, async ({ url }) => {
      if (!url.endsWith("/prepare")) return;
      await writeFile(join(folder, "index.html"), "written meanwhile");
    });
    const { publish } = await given();

    expect(await publish(folder)).toEqual({
      status: 1,
      out: "",
      error:
        "Nothing was published: a file could not be read, or changed meanwhile. Run this again once nothing writes to the folder.\n",
    });
    expect(await recent()).toEqual([]);
  });

  test("on the way to the application is told by its name", async () => {
    const { front, given } = await machine();
    const { publish } = await given();
    front.close();

    expect(await publish(folderOf(site))).toMatchObject({
      status: 1,
      out: "",
      error: expect.stringContaining("got no answer: ECONNREFUSED."),
    });
  });

  test("when it is told to stop publishes nothing, and says so", async () => {
    const asked = Promise.withResolvers<void>();
    const { given, front, cwd } = await machine({}, async ({ url }) => {
      if (!url.endsWith("/prepare")) return;
      asked.resolve();
      await new Promise((resolve) => setTimeout(resolve, 60_000).unref());
    });
    const { ticket } = await given();

    const ended = await run(
      "node",
      [`.${SCRIPT}`, `${front.origin}/publishing/versions`, folderOf(site)],
      { cwd, env: { DRAFTBOX_TICKET: ticket }, signal: asked.promise },
    );

    expect(ended).toEqual({
      status: 1,
      out: "",
      error: "Nothing was published: this was stopped before.\n",
    });
    expect(await recent()).toEqual([]);
  });
});

describe("an agent that asks to publish a folder", () => {
  test("is refused alike for a prototype that is not there and for one that is not the person's, and when the person took back what they allowed", async () => {
    const { ask } = await machine();

    const answers = [
      await ask(portal.id),
      await ask("n0n0n0n0n0n0"),
      await ask("../spaces"),
    ];
    await pool.query("DELETE FROM authorization_grants");
    const revoked = await ask();

    expect(new Set(answers.map((one) => JSON.stringify(one))).size).toBe(1);
    expect([...answers, revoked].map(({ isError }) => isError)).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(
      [answers[0], revoked].map((one) => one?.content),
    ).toMatchInlineSnapshot(`
      [
        [
          {
            "text": "The person owns no prototype with this id: there may be none, or it is in a space of someone else, whose versions only its owner sees and publishes. Call view_space on a space they own for the ids of its prototypes.",
            "type": "text",
          },
        ],
        [
          {
            "text": "The person took back what they had allowed this application to do.",
            "type": "text",
          },
        ],
      ]
    `);
    const { rows } = await pool.query("SELECT * FROM publishing_tickets");
    expect(rows).toEqual([]);
  });
});
