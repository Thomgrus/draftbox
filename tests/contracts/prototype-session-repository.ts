import { describe, expect, test } from "vitest";
import {
  parsePrototypeSessionId,
  parseSessionId,
  type Session,
} from "../../src/domain/session.ts";
import { unwrap } from "../unwrap.ts";
import {
  always,
  hero,
  landing,
  type OpenStore,
  owner,
  pricing,
  type Store,
} from "./store.ts";

const parent = unwrap(parseSessionId("a".repeat(64)));
const otherParent = unwrap(parseSessionId("b".repeat(64)));
const missing = unwrap(parseSessionId("c".repeat(64)));
// The first has the id of a session: the two are stored apart.
const first = unwrap(parsePrototypeSessionId("a".repeat(64)));
const second = unwrap(parsePrototypeSessionId("d".repeat(64)));
const STORED = { ok: true, value: undefined };

const at = (time: string) => new Date(`2026-03-01T${time}Z`);

const session: Session = {
  email: owner,
  openedAt: at("08:00:00"),
  lastSeenAt: at("09:00:00"),
};

// A storage that holds a space, its two prototypes and two sessions.
async function seeded(open: OpenStore) {
  const store = await open();
  await store.spaces.insert(landing, owner, always);
  await store.prototypes.insert(hero, always);
  await store.prototypes.insert(pricing, always);
  await store.sessions.insert(parent, session);
  await store.sessions.insert(otherParent, {
    ...session,
    openedAt: at("08:30:00"),
  });
  return store;
}

const atHero = { sessionId: parent, prototypeId: hero.id };

export function prototypeSessionRepositoryContract(open: OpenStore): void {
  describe("PrototypeSessionRepository", () => {
    test("finds a stored prototype session by its id, and none by another", async () => {
      const store = await seeded(open);
      const atPricing = { sessionId: otherParent, prototypeId: pricing.id };

      const stored = [
        await store.prototypeSessions.insert(first, atHero),
        await store.prototypeSessions.insert(second, atPricing),
      ];

      expect(stored).toEqual([STORED, STORED]);
      expect(await store.prototypeSessions.find(first)).toEqual(atHero);
      expect(await store.prototypeSessions.find(second)).toEqual(atPricing);
      expect(
        await store.prototypeSessions.find(
          unwrap(parsePrototypeSessionId("b".repeat(64))),
        ),
      ).toBeUndefined();
    });

    test("refuses a second prototype session under an id, and keeps the first", async () => {
      const store = await seeded(open);
      await store.prototypeSessions.insert(first, atHero);

      const inserted = store.prototypeSessions.insert(first, {
        sessionId: otherParent,
        prototypeId: pricing.id,
      });

      await expect(inserted).rejects.toThrow();
      expect(await store.prototypeSessions.find(first)).toEqual(atHero);
    });

    test("replaces the prototype session a session had for the same prototype, and no other", async () => {
      const store = await seeded(open);
      const third = unwrap(parsePrototypeSessionId("e".repeat(64)));
      const fourth = unwrap(parsePrototypeSessionId("f".repeat(64)));
      const atPricing = { sessionId: parent, prototypeId: pricing.id };
      const ofOther = { sessionId: otherParent, prototypeId: hero.id };
      await store.prototypeSessions.insert(first, atHero);
      await store.prototypeSessions.insert(second, atPricing);
      await store.prototypeSessions.insert(third, ofOther);

      const replaced = await store.prototypeSessions.insert(fourth, atHero);

      expect(replaced).toEqual(STORED);
      expect(await store.prototypeSessions.find(first)).toBeUndefined();
      expect(await store.prototypeSessions.find(fourth)).toEqual(atHero);
      expect(await store.prototypeSessions.find(second)).toEqual(atPricing);
      expect(await store.prototypeSessions.find(third)).toEqual(ofOther);
    });

    test("takes again a prototype session under the id it has", async () => {
      const store = await seeded(open);
      await store.prototypeSessions.insert(first, atHero);

      const again = await store.prototypeSessions.insert(first, atHero);

      expect(again).toEqual(STORED);
      expect(await store.prototypeSessions.find(first)).toEqual(atHero);
    });

    test("stores no prototype session that depends on a session not stored", async () => {
      const store = await seeded(open);

      const inserted = await store.prototypeSessions.insert(first, {
        ...atHero,
        sessionId: missing,
      });

      expect(inserted).toEqual({ ok: false, error: "session-not-found" });
      expect(await store.prototypeSessions.find(first)).toBeUndefined();
    });

    test.each([
      ["was never stored", async () => {}],
      [
        "was deleted",
        async (store: Store) => {
          await store.spaces.insert(landing, owner, always);
          await store.prototypes.insert(hero, always);
          await store.prototypes.delete(hero.id, () => new Date());
        },
      ],
    ])(
      "stores no prototype session for a prototype that %s",
      async (_, arrange) => {
        const store = await open();
        await store.sessions.insert(parent, session);
        await arrange(store);

        const inserted = await store.prototypeSessions.insert(first, atHero);

        expect(inserted).toEqual({ ok: false, error: "prototype-not-found" });
        expect(await store.prototypeSessions.find(first)).toBeUndefined();
      },
    );

    test("ends with the session it depends on, and leaves the others", async () => {
      const store = await seeded(open);
      const ofOther = { sessionId: otherParent, prototypeId: hero.id };
      await store.prototypeSessions.insert(first, atHero);
      await store.prototypeSessions.insert(second, ofOther);

      await store.sessions.delete(parent);

      expect(await store.prototypeSessions.find(first)).toBeUndefined();
      expect(await store.prototypeSessions.find(second)).toEqual(ofOther);
    });

    test("ends when the session it depends on is deleted as dead", async () => {
      const store = await seeded(open);
      const ofOther = { sessionId: otherParent, prototypeId: hero.id };
      await store.prototypeSessions.insert(first, atHero);
      await store.prototypeSessions.insert(second, ofOther);

      await store.sessions.deleteDead({
        openedAt: at("08:00:00"),
        lastSeenAt: at("07:00:00"),
      });

      expect(await store.prototypeSessions.find(first)).toBeUndefined();
      expect(await store.prototypeSessions.find(second)).toEqual(ofOther);
    });

    test("does not come back when a session is stored again under the id of the one it depended on", async () => {
      const store = await seeded(open);
      await store.prototypeSessions.insert(first, atHero);
      await store.sessions.delete(parent);

      await store.sessions.insert(parent, session);

      expect(await store.prototypeSessions.find(first)).toBeUndefined();
    });
  });
}
