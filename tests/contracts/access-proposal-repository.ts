import { describe, expect, test } from "vitest";
import type {
  AccessProposalRepository,
  AgentGrantRepository,
} from "../../src/application/ports/driven.ts";
import { parseProposalId } from "../../src/domain/access-proposal.ts";
import {
  clientNameOf,
  type GrantId,
  parseClientId,
  parseGrantId,
} from "../../src/domain/agent.ts";
import { parseProposedEmail } from "../../src/domain/email.ts";
import { unwrap } from "../unwrap.ts";
import type { Allowed } from "./agent-grant-repository.ts";
import {
  always,
  clients,
  guest,
  hero,
  landing,
  owner,
  portal,
  pricing,
  type Store,
} from "./store.ts";

// Hands over a storage that holds nothing, on a clock that stands still.
export type OpenProposals = () => Promise<{
  readonly store: Pick<Store, "spaces" | "prototypes"> & {
    readonly agentGrants: AgentGrantRepository;
    readonly accessProposals: AccessProposalRepository;
  };
  readonly allow: (allowed: Allowed) => Promise<GrantId>;
  // Sets the clock that many seconds after it was opened.
  readonly after: (seconds: number) => void;
  readonly start: Date;
}>;

const agent = unwrap(parseClientId("https://agent.example/client.json"));
const other = unwrap(parseClientId("https://other.example/client.json"));
const first = unwrap(parseProposalId("a".repeat(64)));
const second = unwrap(parseProposalId("b".repeat(64)));
const third = unwrap(parseProposalId("c".repeat(64)));
const email = unwrap(parseProposedEmail("lea@example.org"));
const MINUTE = 60_000;
const HOUR = 3600;
// As many as nothing here reaches.
const MANY = 100;

const allowed: Allowed = {
  person: owner,
  client: agent,
  name: clientNameOf("Example Agent"),
  scopes: new Set(["read", "publish"]),
  allowedAt: new Date("2026-02-28T09:00:00Z"),
  lasts: HOUR,
  holds: [],
};

// A storage with prototypes in two spaces, and two clients allowed.
async function seeded(open: OpenProposals) {
  const opened = await open();
  const { spaces, prototypes } = opened.store;
  for (const each of [landing, clients]) {
    await spaces.insert(each, owner, always);
  }
  for (const each of [hero, pricing, portal]) {
    await prototypes.insert(each, always);
  }
  const grant = await opened.allow(allowed);
  return {
    ...opened,
    proposals: opened.store.accessProposals,
    grant,
    otherGrant: await opened.allow({
      ...allowed,
      client: other,
      name: undefined,
    }),
    proposed: { grant, prototypeId: hero.id, email },
  };
}

export function accessProposalRepositoryContract(open: OpenProposals): void {
  describe("AccessProposalRepository", () => {
    test("finds a proposal by its id, any number of times, with what proposed it, how long ago and for how long", async () => {
      const { proposals, otherGrant, proposed, after } = await seeded(open);
      await proposals.insert(first, proposed, MINUTE, MANY);
      await proposals.insert(
        second,
        { ...proposed, grant: otherGrant, prototypeId: pricing.id },
        2 * MINUTE,
        MANY,
      );
      after(10);

      const found = {
        prototypeId: hero.id,
        email,
        client: agent,
        name: "Example Agent",
        ago: 10_000,
        left: 50_000,
      };
      expect(await proposals.find(first, owner)).toEqual(found);
      expect(await proposals.find(first, owner)).toEqual(found);
      expect(await proposals.find(second, owner)).toEqual({
        prototypeId: pricing.id,
        email,
        client: other,
        name: undefined,
        ago: 10_000,
        left: 110_000,
      });
      expect(await proposals.find(third, owner)).toBeUndefined();
    });

    test("hands a proposal over once, and knows it no more", async () => {
      const { proposals, proposed } = await seeded(open);
      await proposals.insert(first, proposed, MINUTE, MANY);
      await proposals.insert(second, proposed, MINUTE, MANY);

      const taken = [
        await proposals.take(first, owner),
        await proposals.take(first, owner),
      ];

      expect(taken).toEqual([{ prototypeId: hero.id, email }, undefined]);
      expect(await proposals.find(first, owner)).toBeUndefined();
      expect(await proposals.find(second, owner)).toBeDefined();
      expect(await proposals.take(third, owner)).toBeUndefined();
    });

    test("tells nobody but who gave the grant of a proposal, and leaves it to them", async () => {
      const { proposals, proposed } = await seeded(open);
      await proposals.insert(first, proposed, MINUTE, MANY);

      expect(await proposals.find(first, guest)).toBeUndefined();
      expect(await proposals.take(first, guest)).toBeUndefined();
      // Nor the one the address is of.
      expect(await proposals.find(first, email)).toBeUndefined();
      expect(await proposals.take(first, email)).toBeUndefined();

      expect(await proposals.take(first, owner)).toBeDefined();
    });

    test("ends a proposal once its time is over", async () => {
      const { proposals, proposed, after, start } = await seeded(open);
      after(10);

      const ends = await proposals.insert(first, proposed, MINUTE, MANY);

      expect(ends).toEqual({
        ok: true,
        value: new Date(start.getTime() + 70_000),
      });
      after(69);
      expect(await proposals.find(first, owner)).toBeDefined();
      after(70);
      expect(await proposals.find(first, owner)).toBeUndefined();
      expect(await proposals.take(first, owner)).toBeUndefined();
      after(69);
      expect(await proposals.take(first, owner)).toBeDefined();
    });

    test("ends a proposal with its grant when that is over sooner", async () => {
      const { proposals, proposed, after, start } = await seeded(open);
      after(HOUR - 1);

      const ends = await proposals.insert(first, proposed, MINUTE, MANY);

      expect(ends).toEqual({
        ok: true,
        value: new Date(start.getTime() + HOUR * 1000),
      });
      after(HOUR);
      expect(await proposals.take(first, owner)).toBeUndefined();
    });

    test("stores no more than so many that wait under one grant: neither one that was answered nor one that is over counts", async () => {
      const { proposals, proposed, otherGrant, after } = await seeded(open);
      const insert = (id: typeof first, grant = proposed.grant) =>
        proposals.insert(id, { ...proposed, grant }, MINUTE, 1);
      const tooMany = { ok: false, error: "too-many-proposals" };

      expect(await insert(first)).toMatchObject({ ok: true });
      expect(await insert(second)).toEqual(tooMany);
      expect(await proposals.find(second, owner)).toBeUndefined();
      expect(await insert(third, otherGrant)).toMatchObject({ ok: true });
      await proposals.take(first, owner);
      expect(await insert(second)).toMatchObject({ ok: true });
      after(59);
      expect(await insert(first)).toEqual(tooMany);
      after(60);
      expect(await insert(first)).toMatchObject({ ok: true });
    });

    test("stores no proposal for a grant or a prototype that is not stored", async () => {
      const { store, proposals, proposed } = await seeded(open);
      await store.prototypes.delete(pricing.id, () => new Date());

      const inserted = [
        await proposals.insert(
          first,
          { ...proposed, grant: unwrap(parseGrantId("none")) },
          MINUTE,
          MANY,
        ),
        await proposals.insert(
          second,
          { ...proposed, prototypeId: pricing.id },
          MINUTE,
          MANY,
        ),
      ];

      expect(inserted).toEqual([
        { ok: false, error: "grant-not-found" },
        { ok: false, error: "prototype-not-found" },
      ]);
      expect(await proposals.find(first, owner)).toBeUndefined();
      expect(await proposals.find(second, owner)).toBeUndefined();
    });

    test("refuses a second proposal under an id, and keeps the first", async () => {
      const { proposals, proposed } = await seeded(open);
      await proposals.insert(first, proposed, MINUTE, MANY);

      const inserted = proposals.insert(
        first,
        { ...proposed, prototypeId: pricing.id },
        MINUTE,
        MANY,
      );

      await expect(inserted).rejects.toThrow();
      expect(await proposals.find(first, owner)).toMatchObject({
        prototypeId: hero.id,
      });
    });

    test("ends a proposal with its grant when the person revokes it, and leaves the others", async () => {
      const { store, proposals, proposed, otherGrant } = await seeded(open);
      await proposals.insert(first, proposed, MINUTE, MANY);
      await proposals.insert(
        second,
        { ...proposed, grant: otherGrant },
        MINUTE,
        MANY,
      );

      await store.agentGrants.revoke(owner, agent);

      expect(await proposals.take(first, owner)).toBeUndefined();
      expect(await proposals.take(second, owner)).toBeDefined();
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
      "ends a proposal when %s is deleted, and leaves the others",
      async (_, remove) => {
        const { store, proposals, proposed } = await seeded(open);
        await proposals.insert(first, proposed, MINUTE, MANY);
        await proposals.insert(
          second,
          { ...proposed, prototypeId: portal.id },
          MINUTE,
          MANY,
        );

        expect(await remove(store)).toBe(true);

        expect(await proposals.take(first, owner)).toBeUndefined();
        expect(await proposals.take(second, owner)).toBeDefined();
      },
    );

    test("deletes the proposals whose time is over, and no other", async () => {
      const { proposals, proposed, after } = await seeded(open);
      await proposals.insert(first, proposed, MINUTE, MANY);
      await proposals.insert(second, proposed, MINUTE + 1, MANY);
      after(60);

      await proposals.deleteExpired();

      // Told of what is stored, whether it is over or not.
      after(0);
      expect(await proposals.find(first, owner)).toBeUndefined();
      expect(await proposals.find(second, owner)).toBeDefined();
    });

    test("has the person told of no client for a proposal alone: it can do nothing with it", async () => {
      const { store, proposals, proposed } = await seeded(open);

      await proposals.insert(first, proposed, MINUTE, MANY);

      expect(await store.agentGrants.usableOf(owner)).toEqual([]);
    });
  });
}
