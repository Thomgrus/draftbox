import {
  Client,
  type OAuthClientProvider,
  type OAuthTokens,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { z } from "zod";
import { MCP_METADATA } from "../../src/adapters/http/authorization-addresses.ts";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import { foundSpaceAccess, grant, revoke } from "../../src/domain/access.ts";
import { type Email, parseEmail } from "../../src/domain/email.ts";
import { LIMITS } from "../../src/domain/limits.ts";
import type { Prototype } from "../../src/domain/prototype.ts";
import { parseSpaceSlug, type Space } from "../../src/domain/space.ts";
import { APPLICATION_HEADERS } from "../adapters/http/expected-headers.ts";
import {
  always,
  files,
  prototypeOf,
  publishIn,
  space,
} from "../contracts/store.ts";
import { present, unwrap } from "../unwrap.ts";
import {
  APP,
  asked,
  askedAt,
  browser,
  CLIENT,
  connected,
  decided,
  events,
  exchange,
  MCP,
  owner,
  pool,
  REDIRECT,
  reported,
  routed,
  send,
  sentTo,
  serverWith,
  store,
} from "./agent-authorization.ts";
import {
  agentOf,
  agentWith,
  bearer,
  call,
  NAMED,
  reaching,
  type Send,
  tokenFor,
  tokenOf,
} from "./mcp-client.ts";

// What an agent gets from /mcp, as the client of the library that the
// server is made with reads it: the whole way of a request, from the
// application on a server of Node to Postgres.

const person = unwrap(parseEmail(owner));
const stranger = unwrap(parseEmail("stranger@example.com"));
const onlooker = unwrap(parseEmail("onlooker@example.com"));

const landing = space("k3x9q2m7a1b4");
const clients = space("a1b2c3d4e5f6", "Clients");
const hero = prototypeOf("p1aaaaaaaaaa", landing);
const portal = prototypeOf("p3aaaaaaaaaa", clients, "Portal");
const pricing = prototypeOf("p4aaaaaaaaaa", clients, "Pricing");

const share = (of: Space, by: Email, to: Email, prototype?: Prototype) =>
  store.access.update(of.slug, (access) =>
    grant(
      access,
      by,
      to,
      prototype === undefined
        ? { scope: "space" }
        : { scope: "prototype", prototypeId: prototype.id },
    ),
  );

const withdraw = (of: Space, by: Email, from: Email) =>
  store.access.update(of.slug, (access) =>
    revoke(access, by, from, { scope: "space" }),
  );

beforeEach(async () => {
  await pool.query("TRUNCATE spaces CASCADE");
  await store.spaces.insert(landing, person, always);
  await store.spaces.insert(clients, stranger, always);
  for (const prototype of [hero, portal, pricing]) {
    await store.prototypes.insert(prototype, always);
  }
});

// Where a refusal says to look for what gives tokens.
const METADATA = `resource_metadata="${APP}${MCP_METADATA}"`;

const SpacesPage = z.object({
  spaces: z.array(z.object({ slug: z.string(), owned: z.boolean() })),
  nextPage: z.number().optional(),
});

const textOf = (result: { content: readonly unknown[] }) =>
  JSON.stringify(result.content);

const spaceOf = ({ slug, name, createdAt }: Space) => ({
  slug,
  name,
  url: `${APP}/spaces/${slug}`,
  createdAt: createdAt.toISOString(),
});
const prototypeIn = ({ id, label, createdAt }: Prototype) => ({
  id,
  name: label,
  siteUrl: `https://${id}.prototypes.example/`,
  public: false,
  createdAt: createdAt.toISOString(),
});

describe("an agent that nobody connected yet", () => {
  test("is told where to ask, connects with what it finds there, and reads", async () => {
    let tokens: OAuthTokens | undefined;
    let sentAt: URL | undefined;
    let verifier = "";
    const provider: OAuthClientProvider = {
      redirectUrl: REDIRECT,
      clientMetadataUrl: CLIENT,
      clientMetadata: { redirect_uris: [REDIRECT] },
      clientInformation: () => ({ client_id: CLIENT }),
      tokens: () => tokens,
      saveTokens(given) {
        tokens = given;
      },
      redirectToAuthorization(url) {
        sentAt = url;
      },
      saveCodeVerifier(given) {
        verifier = given;
      },
      codeVerifier: () => verifier,
    };
    const transport = () =>
      new StreamableHTTPClientTransport(new URL(MCP), {
        authProvider: provider,
        fetch: reaching(() => send),
      });
    const first = transport();
    await expect(new Client(NAMED).connect(first)).rejects.toThrow(
      UnauthorizedError,
    );

    const { href, origin, searchParams } = present(sentAt);
    expect(searchParams.get("scope")).toBe("read publish");
    expect(searchParams.get("resource")).toBe(MCP);
    const someone = browser();
    const page = await askedAt(href.replace(origin, ""), someone, owner);
    const { location } = await decided(someone, page, "allow");
    await first.finishAuth(new URL(location).searchParams);
    const client = new Client(NAMED);
    await client.connect(transport());

    expect(tokens).toMatchObject({ scope: "read publish" });
    expect(await client.callTool({ name: "list_spaces" })).toMatchObject({
      structuredContent: { spaces: [{ slug: landing.slug }] },
    });
  });

  test("reads what the resource is, whoever asks", async () => {
    const answer = await send("GET", MCP_METADATA, {});

    expect(answer.status).toBe(200);
    expect(answer.headers).toMatchObject({
      ...APPLICATION_HEADERS,
      "content-type": "application/json",
    });
    expect(JSON.parse(answer.body)).toEqual({
      resource: MCP,
      authorization_servers: [APP],
      scopes_supported: ["read", "publish"],
      bearer_methods_supported: ["header"],
      resource_name: "draftbox",
    });
  });
});

describe("a call that no token which stands comes with", () => {
  const INVALID =
    /^Bearer error="invalid_token", error_description="The token is unknown, over or revoked"/;

  const NOBODY = "The token acts for nobody known here";

  async function refused(answer: Awaited<ReturnType<Send>>) {
    expect(answer.status).toBe(401);
    expect(answer.headers).toMatchObject({
      ...APPLICATION_HEADERS,
      "cache-control": "no-store",
    });
    const challenge = String(answer.headers["www-authenticate"]);
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toContain('scope="read publish"');
    expect(challenge).toContain(METADATA);
    expect(answer.body).not.toContain(landing.slug);
    expect(reported).toEqual([]);
    return challenge;
  }

  test.each([
    ["none", {}],
    ["one of another scheme", { authorization: "Basic b3duZXI6" }],
    ["a scheme alone", { authorization: "Bearer" }],
    ["one that is none of its own", bearer("unknown")],
    ["what no database holds", bearer("a\u00e9b")],
  ])("is refused with %s", async (_, headers) => {
    await refused(await call(headers));
  });

  test("is refused when the token comes by a cookie or in the address", async () => {
    const token = await tokenOf(owner);

    await refused(await call({ cookie: `access_token=${token}` }));
    await refused(
      await call({}, { path: `/mcp?access_token=${token}&token=${token}` }),
    );
    expect((await call(bearer(token))).status).toBe(200);
  });

  test("is refused with the cookies of someone who is signed in", async () => {
    const someone = browser();
    await connected(owner, someone);
    const cookie = someone.cookiesFor("/mcp");
    expect((await send("GET", "/api/session", { cookie })).status).toBe(200);

    await refused(await call({ cookie }));
  });

  test("is refused with a refresh token", async () => {
    const { refresh_token } = await connected(owner);

    expect(await refused(await call(bearer(refresh_token)))).toMatch(INVALID);
  });

  test("is refused once the token is over", async () => {
    const token = await tokenOf(owner);
    await pool.query(
      `UPDATE authorization_tokens SET expires_at = now()
         WHERE kind = 'AccessToken'`,
    );

    expect(await refused(await call(bearer(token)))).toMatch(INVALID);
  });

  test("is refused once the grant is over, as when a code comes back", async () => {
    const someone = browser();
    const page = await asked(someone, owner);
    const { code } = sentTo(await decided(someone, page, "allow"));
    const { json } = await exchange(present(code ?? undefined));
    expect((await call(bearer(json.access_token))).status).toBe(200);

    await exchange(present(code ?? undefined));

    expect(await refused(await call(bearer(json.access_token)))).toMatch(
      INVALID,
    );
  });

  test.each([
    ["for another resource", "aud", "https://elsewhere.example/mcp", ""],
    ["for the application, and not for /mcp", "aud", APP, ""],
    ["for a person of no address", "accountId", "nobody", NOBODY],
    ["to a client of no name", "clientId", "", NOBODY],
  ])("is refused with one given %s", async (_, field, value, why) => {
    const token = await tokenOf(owner);
    await pool.query(
      `UPDATE authorization_tokens
         SET payload = jsonb_set(payload, ARRAY[$1], to_jsonb($2::text))
         WHERE kind = 'AccessToken'`,
      [field, value],
    );

    const challenge = await refused(await call(bearer(token)));
    expect(challenge).toMatch(/^Bearer error="invalid_token", /);
    expect(challenge).toContain(why);
  });

  // The database ties each token to its grant.
  test("is refused with one that stands for no grant", async () => {
    const token = tokenFor(owner, ["read"], "");

    expect(await refused(await call(bearer(token)))).toContain(NOBODY);
  });
});

describe("an agent that the person did not allow to read", () => {
  test("is told so before a tool runs, and what to ask the person for, with what it has", async () => {
    const token = await tokenOf(owner, { scope: "publish" });

    for (const name of ["list_spaces", "view_space", "view_prototype"]) {
      const answer = await call(bearer(token), { name });

      expect(answer.status).toBe(403);
      const challenge = String(answer.headers["www-authenticate"]);
      expect(challenge).toMatch(/^Bearer error="insufficient_scope", /);
      expect(challenge).toContain('scope="read publish"');
      expect(challenge).toContain(METADATA);
      expect(challenge).toContain(
        'error_description="The person has not allowed this application to do this."',
      );
      expect(answer.body).not.toContain(landing.slug);
    }
    expect(reported).toEqual([]);
  });
});

describe("the tools", () => {
  test("are three that only read and five that write, which nothing changes while a client is there", async () => {
    const client = await agentOf(owner);

    const { tools } = await client.listTools();
    const { closed } = await client.listen({ toolsListChanged: true });

    const reading = { readOnlyHint: true, openWorldHint: false };
    const writing = { readOnlyHint: false, openWorldHint: false };
    expect(
      tools.map(({ name, annotations }) => ({ name, annotations })),
    ).toEqual([
      { name: "list_spaces", annotations: reading },
      { name: "view_space", annotations: reading },
      { name: "view_prototype", annotations: reading },
      {
        name: "create_space",
        annotations: {
          ...writing,
          destructiveHint: false,
          idempotentHint: false,
        },
      },
      {
        name: "create_prototype",
        annotations: {
          ...writing,
          destructiveHint: false,
          idempotentHint: false,
        },
      },
      {
        name: "publish_text_files",
        annotations: { ...writing, destructiveHint: true },
      },
      {
        name: "publish_folder",
        annotations: { ...writing, destructiveHint: true },
      },
      {
        name: "propose_access",
        annotations: {
          ...writing,
          destructiveHint: false,
          idempotentHint: false,
        },
      },
    ]);
    // No connection waits for what never comes.
    expect(await closed).toBe("graceful");
  });

  // What a model reads of the tools, word for word: it calls them well or
  // not by this alone, so a change of it is one to look at.
  test("are described to a model that knows nothing else of draftbox", async () => {
    const client = await agentOf(owner);

    const { tools } = await client.listTools();

    expect({
      server: client.getServerVersion(),
      instructions: client.getInstructions(),
      tools,
    }).toMatchSnapshot();
  });

  test("give what the person owns and what is shared with them, as data, with where to open it", async () => {
    await share(clients, stranger, person, portal);
    await publishIn(store, hero.id, (latest) => ({
      prototypeId: hero.id,
      number: (latest?.number ?? 0) + 1,
      files,
      createdAt: new Date("2026-04-01T12:00:00.321Z"),
      client: undefined,
    }));
    const client = await agentOf(owner);

    const listed = await client.callTool({ name: "list_spaces" });
    const viewed = await client.callTool({
      name: "view_space",
      arguments: { space: clients.slug },
    });
    const prototype = await client.callTool({
      name: "view_prototype",
      arguments: { prototype: hero.id },
    });

    expect(listed.structuredContent).toEqual({
      spaces: [
        { ...spaceOf(landing), owned: true },
        { ...spaceOf(clients), owned: false },
      ],
    });
    expect(viewed.structuredContent).toEqual({
      space: spaceOf(clients),
      owned: false,
      prototypes: [prototypeIn(portal)],
    });
    expect(prototype.structuredContent).toEqual({
      prototype: {
        ...prototypeIn(hero),
        url: `${APP}/spaces/${landing.slug}/prototypes/${hero.id}`,
        deletionUrl: `${APP}/spaces/${landing.slug}/prototypes/${hero.id}/deletion`,
        makePublicUrl: `${APP}/spaces/${landing.slug}/prototypes/${hero.id}/public`,
      },
      space: spaceOf(landing),
      versions: [
        {
          number: 1,
          createdAt: "2026-04-01T12:00:00.321Z",
          files: 1,
          bytes: 120,
        },
      ],
    });
    // For the clients that read text alone, the same.
    expect(textOf(prototype)).toBe(
      JSON.stringify([
        { type: "text", text: JSON.stringify(prototype.structuredContent) },
      ]),
    );
  });

  test("give the owner the pages that ask before they delete, where they sign in first and nothing is deleted by going", async () => {
    const client = await agentOf(owner);
    const Deletable = z.object({ deletionUrl: z.url() });
    const viewed = await client.callTool({
      name: "view_space",
      arguments: { space: landing.slug },
    });
    const prototype = await client.callTool({
      name: "view_prototype",
      arguments: { prototype: hero.id },
    });
    const { space } = z
      .object({ space: Deletable })
      .parse(viewed.structuredContent);
    const { prototype: its } = z
      .object({ prototype: Deletable })
      .parse(prototype.structuredContent);

    const asks = [
      await askedAt(space.deletionUrl, browser(), owner),
      await askedAt(its.deletionUrl, browser(), owner),
    ];
    const other = await askedAt(its.deletionUrl, browser(), stranger);

    expect(asks.map(({ status }) => status)).toEqual([200, 200]);
    expect(asks[0]?.body).toContain("<h1>Delete the space Landing pages?</h1>");
    expect(asks[1]?.body).toContain("<h1>Delete Hero v2?</h1>");
    expect(other.status).toBe(404);
    expect(await store.spaces.findBySlugs([landing.slug])).toEqual([landing]);
    expect(await store.prototypes.findById(hero.id)).toEqual(hero);
  });

  test("give the owner the page that asks before it makes a prototype public, where they sign in first, and say of each prototype whether it is", async () => {
    const client = await agentOf(owner);
    const view = async (from = client) => {
      const { structuredContent } = await from.callTool({
        name: "view_prototype",
        arguments: { prototype: hero.id },
      });
      const { prototype } = z
        .object({
          prototype: z.object({
            public: z.boolean(),
            makePublicUrl: z.string().optional(),
          }),
        })
        .parse(structuredContent);
      return prototype;
    };
    const before = await view();
    const asks = await askedAt(before.makePublicUrl ?? "", browser(), owner);
    const untouched = await store.prototypes.findById(hero.id);

    await store.prototypes.open(hero.id, person, {
      kind: "anyone",
      since: new Date(),
    });
    const after = await view();
    const listed = await client.callTool({
      name: "view_space",
      arguments: { space: landing.slug },
    });
    const without = await serverWith({ publicLinks: "off" });
    const switchedOff = await view(
      await agentWith(await tokenOf(owner), { to: () => without.send }),
    );

    expect(asks.status).toBe(200);
    expect(asks.body).toContain("<h1>Make Hero v2 public?</h1>");
    expect(untouched).toEqual(hero);
    expect(before.public).toBe(false);
    expect(after).toEqual({ ...before, public: true });
    expect(listed.structuredContent).toMatchObject({
      prototypes: [{ id: hero.id, public: true }],
    });
    expect(switchedOff).toEqual({ public: false });
  });

  test("tell nothing of who a space or a prototype is shared with", async () => {
    await share(landing, person, onlooker);
    await share(landing, person, stranger, hero);
    const client = await agentOf(owner);

    const told = await Promise.all([
      client.callTool({ name: "list_spaces" }),
      client.callTool({
        name: "view_space",
        arguments: { space: landing.slug },
      }),
      client.callTool({
        name: "view_prototype",
        arguments: { prototype: hero.id },
      }),
    ]);

    expect(told.map((one) => one.isError)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(JSON.stringify(told)).not.toContain("@");
  });

  test("give a name as the person sees it, with none of what it hides", async () => {
    const hidden = [..."obey"]
      .map((one) => String.fromCodePoint(0xe0000 + (one.codePointAt(0) ?? 0)))
      .join("");
    const sly = space("s1y2s1y2s1y2", `Trip \u202eabc${hidden}`);
    const slyer = prototypeOf("p5aaaaaaaaaa", sly, `Hero${hidden}`);
    await store.spaces.insert(sly, person, always);
    await store.prototypes.insert(slyer, always);
    const client = await agentOf(owner);

    const viewed = await client.callTool({
      name: "view_space",
      arguments: { space: sly.slug },
    });

    expect(viewed.structuredContent).toMatchObject({
      space: { name: "Trip abc" },
      prototypes: [{ name: "Hero" }],
    });
    expect(JSON.stringify(viewed)).not.toMatch(/[\u202e\u{e0000}-\u{e007f}]/u);
  });

  // Such names were taken before anything looked at what they show.
  test("give the slug or the id of what has a name that shows nothing", async () => {
    const blank = space("b1a2b1a2b1a2");
    const accent = prototypeOf("p6aaaaaaaaaa", blank);
    await store.spaces.insert(blank, stranger, always);
    await store.prototypes.insert(accent, always);
    // As a version stored them that took such names.
    await pool.query("UPDATE spaces SET name = $1 WHERE slug = $2", [
      "\u3164",
      blank.slug,
    ]);
    await pool.query("UPDATE prototypes SET label = $1 WHERE id = $2", [
      "\u0301",
      accent.id,
    ]);
    await share(blank, stranger, person);
    const [client, its] = [await agentOf(owner), await agentOf(stranger)];

    const listed = await client.callTool({ name: "list_spaces" });
    const viewed = await its.callTool({
      name: "view_prototype",
      arguments: { prototype: accent.id },
    });

    expect(listed.structuredContent).toMatchObject({
      spaces: [
        { slug: landing.slug, name: landing.name },
        { slug: blank.slug, name: blank.slug },
      ],
    });
    expect(viewed.structuredContent).toMatchObject({
      space: { name: blank.slug },
      prototype: { name: accent.id },
    });
  });

  test("list the spaces a page at a time, those of the person first", async () => {
    const others = Array.from({ length: LIMITS.spacesPerAgentAnswer }, (_, i) =>
      space(`z${String(i).padStart(11, "0")}`, `Space ${i}`),
    );
    for (const [i, one] of others.entries()) {
      const by = unwrap(parseEmail(`someone${i}@example.com`));
      await store.spaces.insert(one, by, always);
      await share(one, by, person);
    }
    const client = await agentOf(owner);

    const list = async (page?: number) =>
      SpacesPage.parse(
        (
          await client.callTool({
            name: "list_spaces",
            arguments: page === undefined ? {} : { page },
          })
        ).structuredContent,
      );
    const [first, second, third] = [await list(), await list(2), await list(3)];

    expect(first.spaces).toHaveLength(LIMITS.spacesPerAgentAnswer);
    expect(first.spaces[0]).toEqual({ slug: landing.slug, owned: true });
    expect(first.nextPage).toBe(2);
    expect(second.spaces).toHaveLength(1);
    expect(second.nextPage).toBeUndefined();
    expect(third).toEqual({ spaces: [] });
    expect(
      new Set([...first.spaces, ...second.spaces].map(({ slug }) => slug)),
    ).toEqual(new Set([landing, ...others].map(({ slug }) => slug)));
  });

  test("name no page after the last when it is full", async () => {
    for (let i = 1; i < LIMITS.spacesPerAgentAnswer; i += 1) {
      const by = unwrap(parseEmail(`someone${i}@example.com`));
      const one = space(`z${String(i).padStart(11, "0")}`);
      await store.spaces.insert(one, by, always);
      await share(one, by, person);
    }
    const client = await agentOf(owner);

    const { structuredContent } = await client.callTool({
      name: "list_spaces",
    });

    const { spaces, nextPage } = SpacesPage.parse(structuredContent);
    expect(spaces).toHaveLength(LIMITS.spacesPerAgentAnswer);
    expect(nextPage).toBeUndefined();
  });

  test("answer alike of what is not there, of what is not the person's to see and of what nothing can go by", async () => {
    const client = await agentOf(owner);
    const told = async (name: string, args: Record<string, string>) => {
      const answer = await client.callTool({ name, arguments: args });
      expect(answer.isError).toBe(true);
      expect(answer.structuredContent).toBeUndefined();
      return textOf(answer);
    };

    const spaces = new Set([
      await told("view_space", { space: clients.slug }),
      await told("view_space", { space: "n0n0n0n0n0n0" }),
      await told("view_space", { space: "../spaces" }),
    ]);
    const prototypes = new Set([
      await told("view_prototype", { prototype: portal.id }),
      await told("view_prototype", { prototype: "n0n0n0n0n0n0" }),
      await told("view_prototype", { prototype: "" }),
    ]);

    // What a model reads of a refusal, word for word, as of the tools.
    expect({
      spaces: [...spaces],
      prototypes: [...prototypes],
    }).toMatchInlineSnapshot(`
      {
        "prototypes": [
          "[{"type":"text","text":"The person owns no prototype with this id: there may be none, or it is in a space of someone else, whose versions only its owner sees and publishes. Call view_space on a space they own for the ids of its prototypes."}]",
        ],
        "spaces": [
          "[{"type":"text","text":"The person can open no space with this slug: there may be none, or it is not shared with them, or no longer. Call list_spaces for the slugs of those they can open."}]",
        ],
      }
    `);
    expect(reported).toEqual([]);
  });

  test("give the versions of a prototype to its owner alone", async () => {
    await share(clients, stranger, person);
    const client = await agentOf(owner);

    expect(
      await client.callTool({
        name: "view_prototype",
        arguments: { prototype: portal.id },
      }),
    ).toMatchObject({ isError: true });
  });

  test("tell a model what is wrong with what it gave", async () => {
    const client = await agentOf(owner);

    const answer = await client.callTool({
      name: "list_spaces",
      arguments: { page: 0 },
    });

    expect(answer).toMatchObject({ isError: true });
    expect(textOf(answer)).toContain("page");
  });
});

describe("an agent that asks for a space", () => {
  const Created = z.object({ slug: z.string() });
  const creating = async (token: string, name = "Clients of 2026", to = send) =>
    (await agentWith(token, { to: () => to })).callTool({
      name: "create_space",
      arguments: { name },
    });
  const owned = async (by: Email) =>
    (await listMySpaces(store).execute({ actor: by })).map(({ slug }) => slug);

  test("creates one that the person owns, shared with nobody, where it can then create a prototype", async () => {
    const token = await tokenOf(owner);

    const created = await creating(token);

    const { slug } = Created.parse(created.structuredContent);
    expect(created.structuredContent).toEqual({
      slug,
      name: "Clients of 2026",
      url: `${APP}/spaces/${slug}`,
      createdAt: expect.any(String),
    });
    const client = await agentWith(token);
    expect(await client.callTool({ name: "list_spaces" })).toMatchObject({
      structuredContent: {
        spaces: [
          { slug, owned: true },
          { slug: landing.slug, owned: true },
        ],
      },
    });
    expect(
      await client.callTool({
        name: "create_prototype",
        arguments: { space: slug, name: "Hero" },
      }),
    ).toMatchObject({ structuredContent: { name: "Hero" } });
    const access = await store.access.find(unwrap(parseSpaceSlug(slug)));
    expect(access).toEqual(foundSpaceAccess(person));
    expect(events.at(-1)).toEqual({
      kind: "agent-founded",
      client: CLIENT,
      space: slug,
    });
  });

  test("is refused where the person would be, and is told what to do", async () => {
    const mine = tokenFor(owner, ["publish"]);
    const theirs = tokenFor(stranger, ["publish"]);

    const refusals = [
      await creating(theirs),
      await creating(mine, " "),
      await creating(mine, "\u200b"),
      await creating(mine, "Clients\nof 2026"),
    ];
    for (let i = 1; i < LIMITS.spacesPerOwner; i += 1) {
      await store.spaces.insert(
        space(`z${String(i).padStart(11, "0")}`),
        person,
        always,
      );
    }
    refusals.push(await creating(mine));

    expect(refusals.map(({ isError }) => isError)).toEqual(
      refusals.map(() => true),
    );
    expect(refusals.map(textOf)).toMatchInlineSnapshot(`
      [
        "[{"type":"text","text":"Nothing was created: the person may not create spaces here, and calling again changes nothing. Tell them that whoever runs draftbox decides who may."}]",
        "[{"type":"text","text":"Nothing was created: a name has from 1 to 100 characters, on one line, and at least one that shows. Call again with another name."}]",
        "[{"type":"text","text":"Nothing was created: a name has from 1 to 100 characters, on one line, and at least one that shows. Call again with another name."}]",
        "[{"type":"text","text":"Nothing was created: a name has from 1 to 100 characters, on one line, and at least one that shows. Call again with another name."}]",
        "[{"type":"text","text":"Nothing was created: a person owns 50 spaces at most, and this one already does. Tell them: they can delete one in its settings, or name one of them to use instead."}]",
      ]
    `);
    expect(await owned(stranger)).toEqual([clients.slug]);
    expect(await owned(person)).toHaveLength(LIMITS.spacesPerOwner);
    expect(events).toEqual([{ kind: "founding-refused", client: CLIENT }]);
    expect(reported).toEqual([]);
  });

  test("is told to look for the space before it asks again when its creation failed", async () => {
    const failure = new RangeError("no answer");
    const broken = await serverWith({
      store: {
        spaces: { ...store.spaces, insert: () => Promise.reject(failure) },
      },
    });

    const answer = await creating(
      tokenFor(owner, ["publish"]),
      "Clients",
      broken.send,
    );

    expect(answer).toMatchObject({
      isError: true,
      content: [
        {
          type: "text",
          text: "draftbox failed, through no fault of the call, and the space may have been created or not. Look for it with list_spaces before calling again.",
        },
      ],
    });
    expect(broken.reported).toEqual([failure]);
    expect(broken.events).toEqual([]);
  });
});

describe("an agent that proposes to share a prototype", () => {
  const EMAIL = "lea@example.org";
  const Proposed = z.strictObject({
    confirmationUrl: z.url(),
    expiresAt: z.iso.datetime(),
  });
  const proposing = async (
    token: string,
    email = EMAIL,
    prototype: string = hero.id,
  ) =>
    (await agentWith(token)).callTool({
      name: "propose_access",
      arguments: { prototype, email },
    });
  // Where the page is that asks the owner, in the application.
  const pageOf = async (token: string, email?: string) => {
    const { structuredContent } = await proposing(token, email);
    const { confirmationUrl } = Proposed.parse(structuredContent);
    return confirmationUrl.replace(APP, "");
  };
  const viewersOf = async (of: Space) => {
    const { prototypeViewers } = present(await store.access.find(of.slug));
    return [...prototypeViewers.values()].flatMap((viewers) => [...viewers]);
  };
  const ASKS = "<h1>Give access to this person?</h1>";

  test("gives the page where the person confirms it, signed in, and shares nothing before", async () => {
    const token = await tokenOf(owner);
    const before = Date.now();

    const proposed = await proposing(token);

    const { confirmationUrl, expiresAt } = Proposed.parse(
      proposed.structuredContent,
    );
    expect(confirmationUrl).toMatch(/^https:\/\/[^/]+\/proposals\/[\w-]{43}$/);
    const lasts = Date.parse(expiresAt) - before;
    expect(Math.round(lasts / 60_000)).toBe(15);
    const someone = browser();
    const page = await askedAt(confirmationUrl, someone, owner);
    expect(page.status).toBe(200);
    expect(page.body).toContain(ASKS);
    expect(page.body).toContain("lea@<wbr/><strong>example.org</strong>");
    expect(page.body).toContain("<bdi>Example Agent</bdi>");
    expect(await viewersOf(landing)).toEqual([]);

    const given = await someone.go(confirmationUrl.replace(APP, ""), {
      decision: "allow",
    });

    const itsPage = `/spaces/${landing.slug}/prototypes/${hero.id}`;
    expect(given.location).toBe(`${itsPage}#just-done`);
    expect((await someone.go(itsPage)).body).toContain(
      `<strong>${EMAIL}</strong> can open this prototype`,
    );
    expect(await viewersOf(landing)).toEqual([EMAIL]);
    expect(events.map(({ kind }) => kind)).toEqual([
      "signed-in",
      "agent-allowed",
      "access-proposed",
      "signed-in",
      "access-granted",
    ]);
    expect(JSON.stringify([events, routed])).not.toContain("lea");
    expect(reported).toEqual([]);
    const { rows } = await pool.query("SELECT * FROM access_proposals");
    expect(rows).toEqual([]);
  });

  test("has nothing confirmed by what it holds, by another account nor by another site, whose tries cost the person nothing", async () => {
    const token = await tokenOf(owner);
    const path = await pageOf(token);
    const other = browser();
    await connected(stranger, other);
    const form = {
      origin: APP,
      "sec-fetch-site": "same-origin",
      "content-type": "application/x-www-form-urlencoded",
    };
    const theirs = { cookie: other.cookiesFor(path) };
    const unknown = `/proposals/${"n".repeat(43)}`;
    const shown = async (to: string) => {
      const { status, body } = await send("GET", to, theirs);
      return { status, body: body.replaceAll(to.slice(11), "") };
    };

    for (const decision of ["decision=allow", "decision=refuse"]) {
      for (const headers of [
        bearer(token),
        { cookie: `__Host-session=${token}` },
        { cookie: `__Host-session=${path.slice(11)}` },
      ]) {
        const answer = await send(
          "POST",
          path,
          { ...form, ...headers },
          decision,
        );
        // To sign in, as anyone who shows no session.
        expect(answer.body).toContain("/sign-in?return=");
      }
      const answer = await send("POST", path, { ...form, ...theirs }, decision);
      expect(answer.status).toBe(404);
    }
    expect(await shown(path)).toEqual(await shown(unknown));
    expect(await viewersOf(landing)).toEqual([]);

    const someone = browser();
    await connected(owner, someone);
    const elsewhere = await send(
      "POST",
      path,
      {
        ...form,
        origin: "https://elsewhere.example",
        "sec-fetch-site": "cross-site",
        cookie: someone.cookiesFor(path),
      },
      "decision=allow",
    );
    expect(elsewhere.status).toBe(403);
    expect((await someone.go(path)).body).toContain(ASKS);
    expect((await someone.go(path, { decision: "allow" })).status).toBe(303);
  });

  test("is told the same of an address that has access already, and of that of the person", async () => {
    await share(landing, person, onlooker);
    const token = await tokenOf(owner);

    const told = [
      await proposing(token),
      await proposing(token, onlooker),
      await proposing(token, owner),
    ].map(({ structuredContent, isError, content }) => {
      const { confirmationUrl, expiresAt } = Proposed.parse(structuredContent);
      const number = confirmationUrl.slice(-43);
      return {
        isError,
        content: textOf({ content }).replace(number, "").replace(expiresAt, ""),
      };
    });

    expect(told[1]).toEqual(told[0]);
    expect(told[2]).toEqual(told[0]);
  });

  test("has nothing left to confirm once the person revoked it", async () => {
    const path = await pageOf(await tokenOf(owner));
    const someone = browser();
    await connected(owner, someone);
    expect((await someone.go(path)).body).toContain(ASKS);

    await someone.go("/agents/revocation", { client: CLIENT });

    for (const answer of [
      await someone.go(path),
      await someone.go(path, { decision: "allow" }),
    ]) {
      expect(answer.status).toBe(404);
    }
    expect(await viewersOf(landing)).toEqual([]);
  });

  test("is refused, and told what to do, for an address it may not propose, a prototype that is not theirs and one proposal too many", async () => {
    const token = await tokenOf(owner);

    const refusals = [
      await proposing(token, "lea"),
      await proposing(token, "l\u0435a@example.org"),
      await proposing(token, EMAIL, portal.id),
      await proposing(token, EMAIL, "nothing"),
    ];
    for (let each = 0; each < LIMITS.accessProposalsPerGrant; each += 1) {
      await pageOf(token);
    }
    refusals.push(await proposing(token));

    expect(refusals.map(({ isError }) => isError)).toEqual(
      refusals.map(() => true),
    );
    expect(refusals.map(textOf)).toEqual([
      expect.stringContaining("in plain ASCII"),
      expect.stringContaining("in plain ASCII"),
      expect.stringContaining("owns no prototype with this id"),
      expect.stringContaining("owns no prototype with this id"),
      expect.stringContaining("3 proposals wait for an answer at most"),
    ]);
  });

  test("needs to be allowed to publish", async () => {
    const token = await tokenOf(owner, { scope: "read" });

    const answer = await call(bearer(token), { name: "propose_access" });

    expect(answer.status).toBe(403);
    expect(answer.headers["www-authenticate"]).toContain(
      'scope="publish read"',
    );
  });
});

describe("the rights of an agent", () => {
  test("are those of the person at each call, and not at the one before", async () => {
    await share(clients, stranger, person);
    const client = await agentOf(owner);
    const view = () =>
      client.callTool({
        name: "view_space",
        arguments: { space: clients.slug },
      });
    expect(await view()).toMatchObject({
      structuredContent: { prototypes: [{}, {}] },
    });

    await withdraw(clients, stranger, person);

    expect(await view()).toMatchObject({ isError: true });
    expect(await client.callTool({ name: "list_spaces" })).toMatchObject({
      structuredContent: { spaces: [{ slug: landing.slug }] },
    });
  });

  test("end with the grant, on a client that is connected", async () => {
    const client = await agentWith(await tokenOf(owner));
    await client.callTool({ name: "list_spaces" });

    await pool.query("DELETE FROM authorization_grants");

    await expect(client.callTool({ name: "list_spaces" })).rejects.toThrow(
      UnauthorizedError,
    );
  });

  test("are the same whichever instance of the application answers each call", async () => {
    const other = await serverWith({});
    const instances = [other.send, send];
    let answered = 0;
    const client = await agentWith(await tokenOf(owner), {
      to: () => {
        answered += 1;
        return present(instances[answered % 2]);
      },
    });

    for (let i = 0; i < 4; i += 1) {
      expect(await client.callTool({ name: "list_spaces" })).toMatchObject({
        structuredContent: { spaces: [{ slug: landing.slug }] },
      });
    }

    expect(answered).toBeGreaterThan(4);
    expect(other.routed).toContain("/mcp");
    expect(routed).toContain("/mcp");
    expect([...reported, ...other.reported]).toEqual([]);
  });
});

describe("how agents are answered", () => {
  test.each([
    ["the current version", "auto", "2026-07-28"],
    ["the version before", "legacy", "2025-11-25"],
  ] as const)("to a client of %s of the protocol", async (_, mode, version) => {
    const client = await agentWith(tokenFor(owner), {
      versionNegotiation: { mode },
    });

    expect(client.getNegotiatedProtocolVersion()).toBe(version);
    expect((await client.listTools()).tools).toHaveLength(8);
    expect(await client.callTool({ name: "list_spaces" })).toMatchObject({
      structuredContent: { spaces: [{ slug: landing.slug }] },
    });
    expect(
      await client.callTool({
        name: "view_space",
        arguments: { space: clients.slug },
      }),
    ).toMatchObject({ isError: true });
    await client.close();
  });

  test.each(["GET", "DELETE"])(
    "with no stream and no session: %s is not taken",
    async (method) => {
      const answer = await send(method, "/mcp", bearer(tokenFor(owner)));

      expect(answer.status).toBe(405);
      expect(answer.headers).toMatchObject({ allow: "POST" });
    },
  );

  test("with nothing at another method or address", async () => {
    expect((await send("PUT", "/mcp", {})).status).toBe(404);
    expect((await send("POST", MCP_METADATA, {})).status).toBe(404);
    expect((await send("PUT", "/mcp", {})).headers).toMatchObject(
      APPLICATION_HEADERS,
    );
  });

  test("on no page, of the application or not, with a token or not", async () => {
    const token = tokenFor(owner);

    for (const origin of [APP, "https://elsewhere.example", "null"]) {
      expect((await call({ origin })).status).toBe(403);
      const answer = await call({ origin, ...bearer(token) });
      expect(answer.status).toBe(403);
      expect(answer.body).not.toContain(landing.slug);
      expect(answer.headers["access-control-allow-origin"]).toBeUndefined();
    }
  });

  test("with what is read on this call alone, kept by nobody", async () => {
    const answer = await call(bearer(tokenFor(owner)));

    expect(answer.status).toBe(200);
    expect(answer.headers).toMatchObject({
      ...APPLICATION_HEADERS,
      "cache-control": "no-store",
    });
    expect(answer.headers["set-cookie"]).toBeUndefined();
  });

  test("with a refusal of what is too long to be a call", async () => {
    const headers = {
      ...bearer(tokenFor(owner)),
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };
    const long = (length: number) => {
      const said = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });
      return said + " ".repeat(length - said.length);
    };

    const most = await send("POST", "/mcp", headers, long(1024 * 1024));
    const more = await send("POST", "/mcp", headers, long(1024 * 1024 + 1));

    expect(most.status).toBe(200);
    expect(more.status).toBe(413);
  });

  test("with nothing on the console, under the names of the routes", async () => {
    const said = (["debug", "info", "log", "warn", "error"] as const).map(
      (level) => vi.spyOn(console, level).mockImplementation(() => {}),
    );
    const client = await agentOf(owner);
    await client.callTool({
      name: "view_space",
      arguments: { space: landing.slug },
    });
    await send("GET", MCP_METADATA, {});
    await call({});

    expect(said.flatMap((spy) => spy.mock.calls)).toEqual([]);
    for (const spy of said) spy.mockRestore();
    expect(routed).toContain("/mcp");
    expect(routed).toContain(MCP_METADATA);
    expect(routed.join()).not.toContain(landing.slug);
  });
});

describe("what goes wrong while an agent is answered", () => {
  const SECRET = "owner@example.com at 10.0.0.1";
  const failing = () => Promise.reject(new RangeError(SECRET));

  test("in a tool is reported, and told to the model with no detail", async () => {
    const broken = await serverWith({
      store: { spaces: { ...store.spaces, findBySlugs: failing } },
    });
    const client = await agentWith(tokenFor(owner), {
      to: () => broken.send,
    });

    const answer = await client.callTool({
      name: "view_space",
      arguments: { space: landing.slug },
    });

    expect(answer).toEqual(
      expect.objectContaining({
        isError: true,
        content: [
          {
            type: "text",
            text: "draftbox could not answer, through no fault of the call. Try once more in a moment, then tell the person.",
          },
        ],
      }),
    );
    expect(broken.reported).toEqual([new RangeError(SECRET)]);
  });

  // What the library calls once it has a server, and answers for when it
  // fails.
  test.each(["auto", "legacy"] as const)(
    "in the library is reported, and told to the client with no detail (%s)",
    async (mode) => {
      const client = await agentWith(tokenFor(owner), {
        versionNegotiation: { mode },
      });
      const connect = vi
        .spyOn(McpServer.prototype, "connect")
        .mockImplementationOnce(failing);

      const called = client.callTool({ name: "list_spaces" });

      await expect(called).rejects.toThrow("Internal server error");
      await expect(called).rejects.not.toThrow(SECRET);
      connect.mockRestore();
      expect(reported).toEqual([new RangeError(SECRET)]);
    },
  );

  test("in what a client sends is its own fault, and is not reported", async () => {
    const headers = {
      ...bearer(tokenFor(owner)),
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    const old = { "mcp-protocol-version": "1999-01-01" };
    const now = { "mcp-protocol-version": "2026-07-28" };

    const ask = async (body: string, others: Record<string, string> = {}) =>
      (await send("POST", "/mcp", { ...headers, ...others }, body)).status;

    expect([
      await ask("{"),
      await ask("[]"),
      await ask(JSON.stringify({ jsonrpc: "1.0" })),
      await ask(JSON.stringify(Array(101).fill(ping))),
      await ask(JSON.stringify(ping), { accept: "text/html" }),
      await ask(JSON.stringify(ping), { "content-type": "text/plain" }),
      await ask(JSON.stringify(ping), old),
      await ask(JSON.stringify(ping), now),
    ]).toEqual([400, 400, 400, 400, 406, 415, 400, 400]);
    expect(reported).toEqual([]);
  });

  test("while the token is read is reported, and is not a refusal of the token", async () => {
    const token = await tokenOf(owner);
    const broken = await serverWith({
      storage: (kind) => (kind === "AccessToken" ? { find: failing } : {}),
    });

    const answer = await call(bearer(token), { to: broken.send });

    expect(answer).toMatchObject({ status: 500, body: "" });
    expect(answer.headers["www-authenticate"]).toBeUndefined();
    expect(broken.reported).toEqual([new RangeError(SECRET)]);
  });
});

describe("where a browser is answered", () => {
  // As the form of the page would, from the page itself.
  const form = {
    origin: APP,
    "sec-fetch-site": "same-origin",
    "content-type": "application/x-www-form-urlencoded",
  };

  test("the token of an agent makes no prototype public, and none private, whatever it is shown as", async () => {
    const token = await tokenOf(owner);
    const page = `/spaces/${landing.slug}/prototypes/${hero.id}/public`;
    const shown = [
      bearer(token),
      { cookie: `__Host-session=${token}` },
      { cookie: `access_token=${token}` },
    ];
    const openTo = async () =>
      (await store.prototypes.findById(hero.id))?.openTo.kind;
    const sent = async (path: string) => {
      for (const headers of shown) {
        const answer = await send("POST", path, { ...form, ...headers }, "");
        expect(answer.body).not.toContain(hero.label);
        expect(answer.location).not.toContain("#open-to");
      }
    };
    const api = `/api/prototypes/${hero.id}/public`;
    const asked = async (method: string) => {
      for (const headers of shown) {
        const answer = await send(method, api, { ...form, ...headers }, "");
        expect(answer.status).toBe(401);
      }
    };

    await sent(page);
    await asked("PUT");
    expect(await openTo()).toBe("invited");

    // With the session of the person, the same form does.
    const someone = browser();
    await connected(owner, someone);
    await someone.go(page, {});
    expect(await openTo()).toBe("anyone");

    await sent(`${page}/removal`);
    await asked("DELETE");
    expect(await openTo()).toBe("anyone");
  });

  test.each([
    ["the API", "/api/session", 401, ""],
    ["a page", `/spaces/${landing.slug}`, 303, "/sign-in"],
  ])(
    "the token of an agent opens nothing of %s",
    async (_, path, status, sentTo) => {
      const answer = await send("GET", path, bearer(await tokenOf(owner)));

      expect(answer.status).toBe(status);
      expect(answer.location).toContain(sentTo);
      expect(answer.body).not.toContain(landing.name);
    },
  );
});
