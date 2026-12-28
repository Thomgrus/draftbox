import { describe, expect, test } from "vitest";
import type {
  AgentGrantRepository,
  PublishingTicketRepository,
} from "../../src/application/ports/driven.ts";
import {
  type GrantId,
  parseClientId,
  parseGrantId,
} from "../../src/domain/agent.ts";
import { parsePublishingTicketId } from "../../src/domain/publishing-ticket.ts";
import { unwrap } from "../unwrap.ts";
import type { Allowed } from "./agent-grant-repository.ts";
import {
  always,
  clients,
  hero,
  landing,
  owner,
  portal,
  pricing,
  type Store,
} from "./store.ts";

// Hands over a storage that holds nothing, on a clock that stands still.
export type OpenTickets = () => Promise<{
  readonly store: Pick<Store, "spaces" | "prototypes"> & {
    readonly agentGrants: AgentGrantRepository;
    readonly publishingTickets: PublishingTicketRepository;
  };
  readonly allow: (allowed: Allowed) => Promise<GrantId>;
  // Sets the clock that many seconds after it was opened.
  readonly after: (seconds: number) => void;
  readonly start: Date;
}>;

const agent = unwrap(parseClientId("https://agent.example/client.json"));
const other = unwrap(parseClientId("https://other.example/client.json"));
const first = unwrap(parsePublishingTicketId("a".repeat(64)));
const second = unwrap(parsePublishingTicketId("b".repeat(64)));
const MINUTE = 60_000;
const HOUR = 3600;

const allowed: Allowed = {
  person: owner,
  client: agent,
  name: undefined,
  scopes: new Set(["read", "publish"]),
  allowedAt: new Date("2026-02-28T09:00:00Z"),
  lasts: HOUR,
  holds: [],
};

// A storage with prototypes in two spaces, and two clients allowed.
async function seeded(open: OpenTickets) {
  const opened = await open();
  const { spaces, prototypes } = opened.store;
  for (const each of [landing, clients]) {
    await spaces.insert(each, owner, always);
  }
  for (const each of [hero, pricing, portal]) {
    await prototypes.insert(each, always);
  }
  return {
    ...opened,
    tickets: opened.store.publishingTickets,
    grant: await opened.allow(allowed),
    otherGrant: await opened.allow({
      ...allowed,
      client: other,
      scopes: new Set(["read"]),
    }),
  };
}

export function publishingTicketRepositoryContract(open: OpenTickets): void {
  describe("PublishingTicketRepository", () => {
    test("finds a ticket by its id, any number of times, with the agent and the prototype it was given for", async () => {
      const { tickets, grant, otherGrant } = await seeded(open);

      await tickets.insert(first, { grant, prototypeId: hero.id }, MINUTE);
      await tickets.insert(
        second,
        { grant: otherGrant, prototypeId: pricing.id },
        MINUTE,
      );

      const held = {
        agent: {
          person: owner,
          client: agent,
          grant,
          scopes: allowed.scopes,
        },
        prototypeId: hero.id,
      };
      expect(await tickets.find(first)).toEqual(held);
      expect(await tickets.find(first)).toEqual(held);
      expect(await tickets.find(second)).toEqual({
        agent: {
          person: owner,
          client: other,
          grant: otherGrant,
          scopes: new Set(["read"]),
        },
        prototypeId: pricing.id,
      });
      expect(
        await tickets.find(unwrap(parsePublishingTicketId("c".repeat(64)))),
      ).toBeUndefined();
    });

    test("ends a ticket once its time is over", async () => {
      const { tickets, grant, after, start } = await seeded(open);
      after(10);

      const ends = await tickets.insert(
        first,
        { grant, prototypeId: hero.id },
        MINUTE,
      );

      expect(ends).toEqual({
        ok: true,
        value: new Date(start.getTime() + 70_000),
      });
      after(69);
      expect(await tickets.find(first)).toBeDefined();
      after(70);
      expect(await tickets.find(first)).toBeUndefined();
    });

    test("ends a ticket with its grant when that is over sooner", async () => {
      const { tickets, grant, after, start } = await seeded(open);
      after(HOUR - 1);

      const ends = await tickets.insert(
        first,
        { grant, prototypeId: hero.id },
        MINUTE,
      );

      expect(ends).toEqual({
        ok: true,
        value: new Date(start.getTime() + HOUR * 1000),
      });
      expect(await tickets.find(first)).toBeDefined();
      after(HOUR);
      expect(await tickets.find(first)).toBeUndefined();
    });

    test("stores no ticket for a grant or a prototype that is not stored", async () => {
      const { store, tickets, grant } = await seeded(open);
      await store.prototypes.delete(pricing.id, () => new Date());

      const inserted = [
        await tickets.insert(
          first,
          { grant: unwrap(parseGrantId("none")), prototypeId: hero.id },
          MINUTE,
        ),
        await tickets.insert(
          second,
          { grant, prototypeId: pricing.id },
          MINUTE,
        ),
      ];

      expect(inserted).toEqual([
        { ok: false, error: "grant-not-found" },
        { ok: false, error: "prototype-not-found" },
      ]);
      expect(await tickets.find(first)).toBeUndefined();
      expect(await tickets.find(second)).toBeUndefined();
    });

    test("refuses a second ticket under an id, and keeps the first", async () => {
      const { tickets, grant } = await seeded(open);
      await tickets.insert(first, { grant, prototypeId: hero.id }, MINUTE);

      const inserted = tickets.insert(
        first,
        { grant, prototypeId: pricing.id },
        MINUTE,
      );

      await expect(inserted).rejects.toThrow();
      expect(await tickets.find(first)).toMatchObject({ prototypeId: hero.id });
    });

    test("ends a ticket with its grant when the person revokes it, and leaves the others", async () => {
      const { store, tickets, grant, otherGrant } = await seeded(open);
      const prototypeId = hero.id;
      await tickets.insert(first, { grant, prototypeId }, MINUTE);
      await tickets.insert(second, { grant: otherGrant, prototypeId }, MINUTE);

      await store.agentGrants.revoke(owner, agent);

      expect(await tickets.find(first)).toBeUndefined();
      expect(await tickets.find(second)).toBeDefined();
    });

    test.each([
      [
        "its prototype",
        ({ prototypes }: Pick<Store, "prototypes">) =>
          prototypes.delete(hero.id, () => new Date()),
      ],
      [
        "the space of its prototype",
        ({ spaces }: Pick<Store, "spaces">) =>
          spaces.delete(landing.slug, () => new Date()),
      ],
    ])(
      "ends a ticket when %s is deleted, and leaves the others",
      async (_, remove) => {
        const { store, tickets, grant } = await seeded(open);
        await tickets.insert(first, { grant, prototypeId: hero.id }, MINUTE);
        await tickets.insert(second, { grant, prototypeId: portal.id }, MINUTE);

        expect(await remove(store)).toBe(true);

        expect(await tickets.find(first)).toBeUndefined();
        expect(await tickets.find(second)).toBeDefined();
      },
    );

    test("deletes the tickets whose time is over, and no other", async () => {
      const { tickets, grant, after } = await seeded(open);
      const ticket = { grant, prototypeId: hero.id };
      await tickets.insert(first, ticket, MINUTE);
      await tickets.insert(second, ticket, MINUTE + 1);
      after(60);

      await tickets.deleteExpired();

      // Told of what is stored, whether it is over or not.
      after(0);
      expect(await tickets.find(first)).toBeUndefined();
      expect(await tickets.find(second)).toBeDefined();
    });

    test("has the person told of a client for as long as it holds a ticket, with nothing else left to it", async () => {
      const { store, tickets, grant, after, start } = await seeded(open);
      await tickets.insert(first, { grant, prototypeId: hero.id }, MINUTE);

      after(59);
      const told = await store.agentGrants.usableOf(owner);
      after(60);

      expect(told).toMatchObject([
        { client: agent, endsAt: new Date(start.getTime() + MINUTE) },
      ]);
      expect(await store.agentGrants.usableOf(owner)).toEqual([]);
    });
  });
}
