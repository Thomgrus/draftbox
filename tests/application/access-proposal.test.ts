import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import { randomProposalNumbers } from "../../src/adapters/system/session-tokens.ts";
import {
  confirmProposal,
  proposeAccess,
  refuseProposal,
  viewProposal,
} from "../../src/application/access-proposal.ts";
import { grantAccess } from "../../src/application/grant-access.ts";
import { listSpaceAccess } from "../../src/application/list-space-access.ts";
import {
  foundSpaceAccess,
  grant,
  type SpaceAccess,
} from "../../src/domain/access.ts";
import {
  allowed,
  clientNameOf,
  parseClientId,
} from "../../src/domain/agent.ts";
import { parseEmail, parseProposedEmail } from "../../src/domain/email.ts";
import { LIMITS } from "../../src/domain/limits.ts";
import {
  clients,
  guest,
  hero,
  landing,
  owner,
  portal,
  viewer,
} from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const client = unwrap(parseClientId("https://agent.example/client.json"));
const START = new Date("2026-03-01T12:00:00Z");
const MINUTES = 60_000;
const lea = unwrap(parseProposedEmail("lea@example.org"));
const colleague = unwrap(parseProposedEmail("colleague@example.com"));
const wholeSpace = { scope: "space" } as const;
const heroAlone = { scope: "prototype", prototypeId: hero.id } as const;

const founded = foundSpaceAccess(owner);
const letIn = (
  access: SpaceAccess,
  target: typeof wholeSpace | typeof heroAlone,
  ...emails: readonly (typeof guest)[]
) =>
  emails.reduce(
    (before, email) => unwrap(grant(before, owner, email, target)),
    access,
  );

// The owner has a space with a prototype, hero, and views one of a guest,
// with portal. The clock stands still until it is set.
async function setup(access = founded) {
  let now = START;
  const store = inMemoryStore(
    {
      spaces: [
        { space: landing, access },
        {
          space: clients,
          access: unwrap(
            grant(foundSpaceAccess(guest), guest, owner, wholeSpace),
          ),
        },
      ],
      prototypes: [hero, portal],
    },
    () => now,
  );
  const scopes = new Set(["publish"] as const);
  const agent = {
    person: owner,
    client,
    scopes,
    grant: await store.allow({
      person: owner,
      client,
      name: clientNameOf("Example Agent"),
      scopes,
      allowedAt: START,
      lasts: 24 * 3600,
      holds: [],
    }),
  };
  const deps = {
    ...store,
    proposalNumbers: randomProposalNumbers,
    grantAccess: grantAccess(store),
  };
  const propose = proposeAccess(deps);
  const actor = unwrap(allowed(agent, "publish"));
  return {
    store,
    actor,
    propose: (email = lea, prototypeId = hero.id) =>
      propose.execute({ actor, prototypeId, email }),
    view: viewProposal(deps),
    confirm: confirmProposal(deps),
    refuse: refuseProposal(deps),
    // Who the owner let open hero on its own.
    async opened() {
      const listed = await listSpaceAccess(store).execute({
        actor: owner,
        space: landing.slug,
      });
      return unwrap(listed).shares.flatMap(({ viewers }) => viewers);
    },
    after(milliseconds: number) {
      now = new Date(START.getTime() + milliseconds);
    },
  };
}

const OVER = { ok: false, error: "proposal-over" };

describe("an access that an agent proposes", () => {
  test("gives nobody any, waits a quarter of an hour, and is written down without the address", async () => {
    const { store, propose, opened } = await setup();

    const proposed = await propose();

    expect(proposed).toEqual({
      ok: true,
      value: {
        number: expect.stringMatching(/^[\w-]{43}$/),
        endsAt: new Date(START.getTime() + 15 * MINUTES),
      },
    });
    expect(await opened()).toEqual([]);
    expect(store.events).toEqual([
      {
        kind: "access-proposed",
        client,
        space: landing.slug,
        prototypeId: hero.id,
      },
    ]);
  });

  test("is shown to the person with what proposed it, and changes nothing", async () => {
    const { propose, view, opened, after } = await setup();
    const { number } = unwrap(await propose());
    after(2 * MINUTES);

    const shown = {
      ok: true,
      value: {
        prototype: hero,
        email: lea,
        client,
        name: "Example Agent",
        ago: 2 * MINUTES,
        left: 13 * MINUTES,
        asked: { kind: "to-answer", firstAtDomain: true },
      },
    };
    expect(await view.execute({ actor: owner, number })).toEqual(shown);
    expect(await view.execute({ actor: owner, number })).toEqual(shown);
    expect(await opened()).toEqual([]);
  });

  test.each([
    ["the address of the owner", founded, owner, { kind: "own-address" }],
    [
      "someone who views the space",
      letIn(founded, wholeSpace, viewer),
      viewer,
      { kind: "has-access" },
    ],
    [
      "someone who was let open the prototype",
      letIn(founded, heroAlone, viewer),
      viewer,
      { kind: "has-access" },
    ],
    [
      "someone at a domain of the space",
      founded,
      colleague,
      { kind: "to-answer", firstAtDomain: false },
    ],
  ])("asks what there is to answer about %s", async (_, access, of, asked) => {
    const { propose, view } = await setup(access);
    const email = unwrap(parseProposedEmail(of));
    const { number } = unwrap(await propose(email));

    expect(await view.execute({ actor: owner, number })).toMatchObject({
      value: { email, asked },
    });
  });

  test("is given once the person confirms it, one prototype to one address, and then is over", async () => {
    const { store, propose, view, confirm, refuse, opened } = await setup();
    const { number } = unwrap(await propose());
    const asked = { actor: owner, number };

    const confirmed = await confirm.execute(asked);

    expect(confirmed).toEqual({
      ok: true,
      value: {
        space: landing.slug,
        prototypeId: hero.id,
        email: lea,
        given: true,
      },
    });
    expect(await opened()).toEqual([lea]);
    expect(store.events.at(-1)).toEqual({
      kind: "access-granted",
      space: landing.slug,
      target: heroAlone,
    });
    expect(await confirm.execute(asked)).toEqual(OVER);
    expect(await refuse.execute(asked)).toEqual(OVER);
    expect(await view.execute(asked)).toEqual(OVER);
  });

  test("is given to nobody once the person refuses it, and then is over", async () => {
    const { store, propose, confirm, refuse, opened } = await setup();
    const { number } = unwrap(await propose());
    const asked = { actor: owner, number };

    const refused = await refuse.execute(asked);

    expect(refused).toEqual({
      ok: true,
      value: { space: landing.slug, prototypeId: hero.id },
    });
    expect(await confirm.execute(asked)).toEqual(OVER);
    expect(await opened()).toEqual([]);
    expect(store.events.map(({ kind }) => kind)).toEqual(["access-proposed"]);
  });

  test("is over for anyone else, who cannot answer it in the place of the person", async () => {
    const { propose, view, confirm, refuse } = await setup(
      letIn(founded, wholeSpace, viewer),
    );
    const { number } = unwrap(await propose());

    for (const actor of [viewer, unwrap(parseEmail(lea))]) {
      for (const answer of [view, confirm, refuse]) {
        expect(await answer.execute({ actor, number })).toEqual(OVER);
      }
    }

    expect(await confirm.execute({ actor: owner, number })).toMatchObject({
      ok: true,
    });
  });

  test.each([
    [
      "its time is over",
      async ({ after }: Awaited<ReturnType<typeof setup>>) =>
        after(15 * MINUTES),
    ],
    [
      "the person revoked the agent",
      ({ store }: Awaited<ReturnType<typeof setup>>) =>
        store.agentGrants.revoke(owner, client),
    ],
    [
      "the prototype is deleted",
      ({ store }: Awaited<ReturnType<typeof setup>>) =>
        store.prototypes.delete(hero.id, () => START),
    ],
  ])("is over once %s", async (_, end) => {
    const made = await setup();
    const { number } = unwrap(await made.propose());
    const asked = { actor: owner, number };

    await end(made);

    expect(await made.view.execute(asked)).toEqual(OVER);
    expect(await made.confirm.execute(asked)).toEqual(OVER);
    expect(await made.refuse.execute(asked)).toEqual(OVER);
  });

  // The prototype is deleted between two steps of one answer.
  test.each([["view"], ["confirm"], ["refuse"]] as const)(
    "is over when the prototype is gone in the middle of %s",
    async (step) => {
      const { store, propose } = await setup();
      const { number } = unwrap(await propose());
      const deps = {
        ...store,
        prototypes: { findById: async () => undefined },
        proposalNumbers: randomProposalNumbers,
        grantAccess: grantAccess(store),
      };
      const answers = {
        view: viewProposal(deps),
        confirm: confirmProposal(deps),
        refuse: refuseProposal(deps),
      };

      expect(await answers[step].execute({ actor: owner, number })).toEqual(
        OVER,
      );
    },
  );

  // Nothing changes the owner of a space today: what is given is what the
  // person may give when they confirm, whatever they could when it was
  // proposed.
  test("is nothing that the person may no longer give when they answer", async () => {
    const { store, propose, view, confirm, opened } = await setup();
    const { number } = unwrap(await propose());
    const lost = {
      ...store.access,
      find: async () => foundSpaceAccess(guest),
    };
    const deps = {
      ...store,
      access: lost,
      proposalNumbers: randomProposalNumbers,
      grantAccess: {
        execute: async () => ({ ok: false, error: "space-not-found" }) as const,
      },
    };
    const asked = { actor: owner, number };

    expect(await viewProposal(deps).execute(asked)).toEqual(OVER);
    expect(await view.execute(asked)).toMatchObject({ ok: true });
    expect(await confirmProposal(deps).execute(asked)).toEqual(OVER);

    expect(await confirm.execute(asked)).toEqual(OVER);
    expect(await opened()).toEqual([]);
  });

  test("is not given when the space gives as many accesses as it may, which the person is told", async () => {
    const full = letIn(
      founded,
      wholeSpace,
      ...Array.from({ length: LIMITS.grantsPerSpace }, (_, each) =>
        unwrap(parseEmail(`guest-${each}@example.com`)),
      ),
    );
    const { propose, confirm, opened } = await setup(full);
    const { number } = unwrap(await propose());

    const confirmed = await confirm.execute({ actor: owner, number });

    expect(confirmed).toMatchObject({
      ok: true,
      value: { email: lea, given: false },
    });
    expect(await opened()).toEqual([]);
  });

  test("is for a prototype of the person alone, and under a grant they did not revoke", async () => {
    const { store, propose } = await setup();
    const notFound = { ok: false, error: "prototype-not-found" };

    expect(await propose(lea, portal.id)).toEqual(notFound);
    await store.agentGrants.revoke(owner, client);
    expect(await propose()).toEqual({ ok: false, error: "grant-not-found" });
    await store.prototypes.delete(hero.id, () => START);
    expect(await propose()).toEqual(notFound);
    expect(store.events.map(({ kind }) => kind)).toEqual(["access-refused"]);
  });

  test("tells the agent the same whoever has access already, and whatever became of those before, but for how many wait", async () => {
    const SOMEONE = [owner, viewer, guest, colleague, lea];
    const someone = fc.constantFrom(...SOMEONE);
    await fc.assert(
      fc.asyncProperty(
        fc.uniqueArray(someone),
        fc.uniqueArray(someone),
        fc.array(
          fc.record({
            email: someone,
            next: fc.constantFrom("confirm", "refuse", "view", "wait"),
          }),
          { maxLength: 6 },
        ),
        async (viewers, shared, proposals) => {
          const access = letIn(
            letIn(founded, wholeSpace, ...viewers),
            heroAlone,
            ...shared,
          );
          const { propose, ...answers } = await setup(access);
          let waiting = 0;
          for (const { email, next } of proposals) {
            const told = await propose(unwrap(parseProposedEmail(email)));

            if (waiting === LIMITS.accessProposalsPerGrant) {
              expect(told).toEqual({ ok: false, error: "too-many-proposals" });
              continue;
            }
            expect(told).toEqual({
              ok: true,
              value: {
                number: expect.stringMatching(/^[\w-]{43}$/),
                endsAt: new Date(START.getTime() + 15 * MINUTES),
              },
            });
            waiting += 1;
            if (next === "wait") continue;
            const { number } = unwrap(told);
            await answers[next].execute({ actor: owner, number });
            if (next !== "view") waiting -= 1;
          }
        },
      ),
    );
  });
});
