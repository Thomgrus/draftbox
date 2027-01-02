import { expect, test } from "vitest";
import { explainVisit } from "../../src/application/explain-visit.ts";
import { foundSpaceAccess, grant } from "../../src/domain/access.ts";
import { type Email, parseEmail } from "../../src/domain/email.ts";
import {
  type PrototypeId,
  parsePrototypeId,
} from "../../src/domain/prototype.ts";
import { versionAfter } from "../../src/domain/version.ts";
import {
  files,
  hero,
  landing,
  owner,
  pricing,
  publishIn,
} from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const guest = unwrap(parseEmail("guest@example.com"));
const stranger = unwrap(parseEmail("stranger@example.com"));
const person = (email: Email) => ({ kind: "person", email }) as const;
const anyone = { kind: "anyone" } as const;
const nothing = { ok: false, error: "prototype-not-found" };
const missing = unwrap(parsePrototypeId("p9aaaaaaaaaa"));

// The guest was let in hero, which has a version, and not in pricing, which
// has none. Both are public when asked for.
async function setup(
  opened: "public" | "private",
  publicLinks = true,
): Promise<
  (
    visitor: typeof anyone | ReturnType<typeof person>,
    prototypeId: PrototypeId,
  ) => Promise<unknown>
> {
  const access = unwrap(
    grant(foundSpaceAccess(owner), owner, guest, {
      scope: "prototype",
      prototypeId: hero.id,
    }),
  );
  const store = inMemoryStore({
    spaces: [{ space: landing, access }],
    prototypes: [hero, pricing],
  });
  await publishIn(store, hero.id, (latest) =>
    versionAfter(latest, {
      prototypeId: hero.id,
      files,
      createdAt: new Date("2026-03-01T00:00:00Z"),
      client: undefined,
    }),
  );
  if (opened === "public") {
    for (const { id } of [hero, pricing]) {
      await store.prototypes.open(id, owner, {
        kind: "anyone",
        since: new Date("2026-03-02T00:00:00Z"),
      });
    }
  }
  const explain = explainVisit({ ...store, publicLinks });
  return (visitor, prototypeId) => explain.execute({ visitor, prototypeId });
}

test("tells who may view a prototype whether it has a version, and anyone else nothing of it", async () => {
  const told = await setup("private");

  expect(await told(person(guest), hero.id)).toEqual({
    ok: true,
    value: { label: hero.label, published: true },
  });
  expect(await told(person(owner), pricing.id)).toEqual({
    ok: true,
    value: { label: pricing.label, published: false },
  });
  expect(await told(person(stranger), hero.id)).toEqual(nothing);
  expect(await told(person(stranger), pricing.id)).toEqual(nothing);
  expect(await told(person(guest), pricing.id)).toEqual(nothing);
  expect(await told(person(stranger), missing)).toEqual(nothing);
  expect(await told(anyone, hero.id)).toEqual(nothing);
  expect(await told(anyone, missing)).toEqual(nothing);
});

test("tells who was not invited to a public prototype whether it has a version, and not its label", async () => {
  const told = await setup("public");

  for (const visitor of [anyone, person(stranger)]) {
    expect(await told(visitor, hero.id)).toEqual({
      ok: true,
      value: { label: undefined, published: true },
    });
    expect(await told(visitor, pricing.id)).toEqual({
      ok: true,
      value: { label: undefined, published: false },
    });
  }
  expect(await told(person(guest), hero.id)).toMatchObject({
    value: { label: hero.label },
  });
  expect(await told(anyone, missing)).toEqual(nothing);
});

test("looks no further for who did not sign in than whether the prototype is public", async () => {
  const asked: string[] = [];
  const never = async (): Promise<never> => {
    throw new Error("looked further");
  };
  const store = inMemoryStore({
    spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
    prototypes: [hero],
  });
  const explain = explainVisit({
    publicLinks: true,
    prototypes: {
      findById(id) {
        asked.push(id);
        return store.prototypes.findById(id);
      },
    },
    access: { find: never },
    versions: { recent: never },
  });
  const told = (prototypeId: PrototypeId) =>
    explain.execute({ visitor: anyone, prototypeId });

  expect(await told(hero.id)).toEqual(nothing);
  expect(await told(missing)).toEqual(nothing);
  expect(asked).toEqual([hero.id, missing]);
});

test("tells as of a private prototype where public links are switched off", async () => {
  const told = await setup("public", false);

  expect(await told(anyone, hero.id)).toEqual(nothing);
  expect(await told(person(stranger), hero.id)).toEqual(nothing);
  expect(await told(person(guest), hero.id)).toMatchObject({ ok: true });
});
