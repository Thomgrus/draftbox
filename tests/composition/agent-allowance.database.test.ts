import { sql } from "drizzle-orm";
import { Pool } from "pg";
import {
  beforeEach,
  describe,
  expect,
  inject,
  onTestFinished,
  test,
} from "vitest";
import { z } from "zod";
import { postgresDatabase } from "../../src/adapters/postgres/database.ts";
import { postgresStore } from "../../src/adapters/postgres/store.ts";
import { listMySpaces } from "../../src/application/list-my-spaces.ts";
import { parseClientId } from "../../src/domain/agent.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { LIMITS } from "../../src/domain/limits.ts";
import { always, prototypeOf, space } from "../contracts/store.ts";
import { present, unwrap } from "../unwrap.ts";
import {
  CLIENT,
  clientWith,
  documents,
  owner,
  pool,
  serverWith,
  standing,
  store,
} from "./agent-authorization.ts";
import { agentWith, bearer, tokenFor, tokenOf } from "./mcp-client.ts";

// How often an agent is answered, from the application on a server of Node
// to Postgres, on a clock that stands still until a test sets it.

const START = new Date("2026-03-01T12:00:00Z");
const person = unwrap(parseEmail(owner));
const client = unwrap(parseClientId(CLIENT));
const landing = space("k3x9q2m7a1b4");
const hero = prototypeOf("p1aaaaaaaaaa", landing);

let instant = START;
const now = () => sql`${instant.toISOString()}::timestamptz`;
const allowancesIn = (from: Pool) => ({
  agentAllowances: postgresStore(postgresDatabase(from), now).agentAllowances,
});
const instance = (from = pool) => serverWith({ store: allowancesIn(from) });

beforeEach(async () => {
  instant = START;
  await pool.query("TRUNCATE spaces CASCADE");
  await store.spaces.insert(landing, person, always);
  await store.prototypes.insert(hero, always);
});

// Spends the allowance of the agent of the owner but for that much.
const leave = (rest: number) =>
  allowancesIn(pool).agentAllowances.spend(
    { person, client },
    LIMITS.agentAllowance - rest,
    LIMITS.agentAllowanceTime,
  );

type Instance = Awaited<ReturnType<typeof instance>>;

// Asks for the spaces with a token, any number of times on one client.
async function reader({ send }: Pick<Instance, "send">, token: string) {
  const connected = await agentWith(token, { to: () => send });
  return () => connected.callTool({ name: "list_spaces" });
}

const answered = { structuredContent: { spaces: [{ slug: landing.slug }] } };
const waiting = (seconds: number) => ({
  isError: true,
  content: [
    {
      type: "text",
      text: `Nothing was done: this application calls draftbox too often for this person. Wait ${seconds} seconds, then call again, and less often.`,
    },
  ],
});

describe("an agent that spent its allowance", () => {
  test("is told how long to wait by any tool, and is answered once it waited", async () => {
    const { send, reported } = await instance();
    const agent = await agentWith(tokenFor(owner), { to: () => send });
    const read = () => agent.callTool({ name: "list_spaces" });
    await leave(1);
    expect(await read()).toMatchObject(answered);

    instant = new Date(START.getTime() + 18_000);
    expect(await read()).toMatchObject(waiting(42));
    expect(
      await agent.callTool({
        name: "create_prototype",
        arguments: { space: landing.slug, name: "Pricing" },
      }),
    ).toMatchObject(waiting(42));
    // It still learns what the tools are: nothing is read for that.
    expect((await agent.listTools()).tools).not.toEqual([]);

    instant = new Date(START.getTime() + LIMITS.agentAllowanceTime);
    expect(await read()).toMatchObject(answered);
    expect(
      (await store.prototypes.findBySpace(landing.slug)).map(({ id }) => id),
    ).toEqual([hero.id]);
    expect(reported).toEqual([]);
  });

  test("creates no space, which costs it as much as publishing does", async () => {
    const { send } = await instance();
    const token = tokenFor(owner, ["create-space"]);
    const agent = await agentWith(token, { to: () => send });
    const create = () =>
      agent.callTool({ name: "create_space", arguments: { name: "Clients" } });
    const { publish, "create-space": cost } = LIMITS.agentCallCost;
    expect(cost).toBe(publish);

    await leave(cost);
    expect((await create()).isError).toBeUndefined();
    expect(await create()).toMatchObject(waiting(60));

    const owned = await listMySpaces(store).execute({ actor: person });
    expect(owned).toHaveLength(2);
  });

  test("publishes nothing more with a ticket, and is told so in a 429", async () => {
    const { send, reported } = await instance();
    const token = await tokenOf(owner, { scope: "publish" });
    const agent = await agentWith(token, { to: () => send });
    const { structuredContent } = await agent.callTool({
      name: "publish_folder",
      arguments: { prototype: hero.id },
    });
    const { publish } = z
      .object({ publish: z.string() })
      .parse(structuredContent);
    const [ticket = ""] = /(?<==)\S+/.exec(publish) ?? [];
    const prepare = () =>
      send(
        "POST",
        "/publishing/versions/prepare",
        bearer(ticket),
        JSON.stringify({ files: [] }),
      );
    // The tool that gave the ticket was the first to spend.
    const cost = LIMITS.agentCallCost.publish;
    await leave(2 * cost);
    expect((await prepare()).status).toBe(422);

    instant = new Date(START.getTime() + 500);
    const refused = await prepare();

    expect(refused.status).toBe(429);
    expect(refused.headers).toMatchObject({ "retry-after": "60" });
    expect(JSON.parse(refused.body)).toEqual({
      status: 429,
      code: "too-many-calls",
    });
    instant = new Date(START.getTime() + LIMITS.agentAllowanceTime);
    expect((await prepare()).status).toBe(422);
    expect(reported).toEqual([]);
  });

  test("gets no other with a new approval of the person, before or after they revoke the first", async () => {
    const application = await instance();
    const first = await reader(application, await tokenOf(owner));
    await leave(0);
    expect(await first()).toMatchObject(waiting(60));

    const second = await reader(application, await tokenOf(owner));
    expect(await second()).toMatchObject(waiting(60));
    await store.agentGrants.revoke(person, client);
    const third = await reader(application, await tokenOf(owner));
    expect(await third()).toMatchObject(waiting(60));
  });

  test("takes nothing from the other agents of the person, nor from the same one for someone else", async () => {
    const application = await instance();
    await leave(0);
    const other = clientWith({ ...Object(documents.get(CLIENT)) });
    const its = tokenFor(owner);
    standing.set("other", { ...present(standing.get(its)), client: other });
    const viewer = tokenFor("viewer@example.com");

    expect(await (await reader(application, its))()).toMatchObject(waiting(60));
    expect(await (await reader(application, "other"))()).toMatchObject(
      answered,
    );
    expect(await (await reader(application, viewer))()).toMatchObject({
      structuredContent: { spaces: [] },
    });
  });
});

test("is answered as many times as its allowance has left, whichever instance each of many calls at once reaches", async () => {
  const elsewhere = new Pool({ connectionString: inject("databaseUrl") });
  onTestFinished(() => elsewhere.end());
  const instances = [await instance(), await instance(elsewhere)];
  const token = tokenFor(owner);
  const readers = await Promise.all(
    instances.map((each) => reader(each, token)),
  );
  await leave(7);

  const answers = await Promise.all(
    Array.from({ length: 10 }, () => readers.map((read) => read())).flat(),
  );

  expect(answers).toHaveLength(20);
  expect(answers.filter(({ isError }) => !isError)).toHaveLength(7);
});

test("does nothing when what an agent spent cannot be counted, says no more than that, and reports it", async () => {
  const lost = new Error("lost");
  const { send, reported } = await serverWith({
    store: {
      agentAllowances: {
        ...store.agentAllowances,
        spend: () => Promise.reject(lost),
      },
    },
  });
  const agent = await agentWith(tokenFor(owner), { to: () => send });

  const answers = [
    await agent.callTool({ name: "list_spaces" }),
    await agent.callTool({
      name: "create_prototype",
      arguments: { space: landing.slug, name: "Pricing" },
    }),
  ];

  // Not that a prototype may have been created: nothing had begun.
  for (const answer of answers) {
    expect(answer).toMatchObject({
      isError: true,
      content: [
        {
          type: "text",
          text: "draftbox could not answer, through no fault of the call. Try once more in a moment, then tell the person.",
        },
      ],
    });
  }
  expect(await store.prototypes.findBySpace(landing.slug)).toHaveLength(1);
  expect(reported).toEqual([lost, lost]);
});
