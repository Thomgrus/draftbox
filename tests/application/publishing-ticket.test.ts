import { describe, expect, test } from "vitest";
import { randomPublishingTickets } from "../../src/adapters/system/session-tokens.ts";
import {
  issuePublishingTicket,
  resolvePublishingTicket,
} from "../../src/application/publishing-ticket.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import {
  type AgentScope,
  allowed,
  parseClientId,
} from "../../src/domain/agent.ts";
import {
  clients,
  guest,
  hero,
  landing,
  owner,
  portal,
} from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const client = unwrap(parseClientId("https://agent.example/client.json"));
const START = new Date("2026-03-01T12:00:00Z");
const MINUTES = 60_000;
const DAY = 24 * 3600;

// The owner has a space with a prototype, hero, and views one of a guest,
// with portal. The clock stands still until it is set.
async function setup(...scopes: readonly AgentScope[]) {
  let now = START;
  const store = inMemoryStore(
    {
      spaces: [
        { space: landing, access: foundSpaceAccess(owner) },
        {
          space: clients,
          access: unwrap(
            grant(foundSpaceAccess(guest), guest, owner, { scope: "space" }),
          ),
        },
      ],
      prototypes: [hero, portal],
    },
    () => now,
  );
  const given = new Set(scopes);
  const agent = {
    person: owner,
    client,
    scopes: given,
    grant: await store.allow({
      person: owner,
      client,
      name: undefined,
      scopes: given,
      allowedAt: START,
      lasts: DAY,
      holds: [],
    }),
  };
  const deps = { ...store, ticketSecrets: randomPublishingTickets };
  return {
    store,
    agent,
    issue: issuePublishingTicket(deps),
    resolve: resolvePublishingTicket(deps),
    after(milliseconds: number) {
      now = new Date(START.getTime() + milliseconds);
    },
  };
}

describe("a publishing ticket", () => {
  test("stands for the agent it was given to and one prototype, for a quarter of an hour", async () => {
    const { agent, issue, resolve, after } = await setup("read", "publish");

    const issued = await issue.execute({
      actor: unwrap(allowed(agent, "publish")),
      prototypeId: hero.id,
    });

    expect(issued).toEqual({
      ok: true,
      value: {
        ticket: expect.stringMatching(/^[\w-]{43}$/),
        prototypeId: hero.id,
        endsAt: new Date(START.getTime() + 15 * MINUTES),
        public: false,
      },
    });
    const { ticket } = unwrap(issued);
    after(15 * MINUTES - 1);
    expect(await resolve.execute({ ticket })).toEqual({
      actor: agent,
      prototypeId: hero.id,
    });
    after(15 * MINUTES);
    expect(await resolve.execute({ ticket })).toBeUndefined();
  });

  test("says when anyone who has the address sees what it publishes", async () => {
    const { store, agent, issue } = await setup("publish");
    const since = { kind: "anyone", since: START } as const;
    await store.prototypes.open(hero.id, owner, since);
    const asked = {
      actor: unwrap(allowed(agent, "publish")),
      prototypeId: hero.id,
    };

    const issued = await issue.execute(asked);
    const switchedOff = await issuePublishingTicket({
      ...store,
      ticketSecrets: randomPublishingTickets,
      publicLinks: false,
    }).execute(asked);

    expect(issued).toMatchObject({ value: { public: true } });
    expect(switchedOff).toMatchObject({ value: { public: false } });
  });

  test("is given for no prototype that the person does not own", async () => {
    const { store, agent, issue } = await setup("publish");
    const actor = unwrap(allowed(agent, "publish"));

    const refused = await issue.execute({ actor, prototypeId: portal.id });

    expect(refused).toEqual({ ok: false, error: "prototype-not-found" });
    await store.prototypes.delete(hero.id, () => START);
    expect(await issue.execute({ actor, prototypeId: hero.id })).toEqual(
      refused,
    );
  });

  test("is given under no grant that the person revoked", async () => {
    const { store, agent, issue } = await setup("publish");
    await store.agentGrants.revoke(owner, client);

    expect(
      await issue.execute({
        actor: unwrap(allowed(agent, "publish")),
        prototypeId: hero.id,
      }),
    ).toEqual({ ok: false, error: "grant-not-found" });
  });

  test("stands for nobody when it was never given, or when its grant does not let it publish", async () => {
    const { store, agent, resolve } = await setup("read");
    const ticket = randomPublishingTickets.draw();

    expect(await resolve.execute({ ticket })).toBeUndefined();
    await store.publishingTickets.insert(
      randomPublishingTickets.idOf(ticket),
      { grant: agent.grant, prototypeId: hero.id },
      MINUTES,
    );
    expect(await resolve.execute({ ticket })).toBeUndefined();
  });
});
