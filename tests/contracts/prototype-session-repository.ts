import { describe, expect, test } from "vitest";
import { parseSessionId, type Session } from "../../src/domain/session.ts";
import { unwrap } from "../unwrap.ts";
import {
  always,
  hero,
  landing,
  type OpenStore,
  owner,
  pricing,
} from "./store.ts";

const parent = unwrap(parseSessionId("a".repeat(64)));
const otherParent = unwrap(parseSessionId("b".repeat(64)));
const first = unwrap(parseSessionId("c".repeat(64)));
const second = unwrap(parseSessionId("d".repeat(64)));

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

      await store.prototypeSessions.insert(first, atHero);
      await store.prototypeSessions.insert(second, atPricing);

      expect(await store.prototypeSessions.find(first)).toEqual(atHero);
      expect(await store.prototypeSessions.find(second)).toEqual(atPricing);
      expect(await store.prototypeSessions.find(parent)).toBeUndefined();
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

    test("refuses a prototype session that depends on a session not stored", async () => {
      const store = await seeded(open);

      const inserted = store.prototypeSessions.insert(first, {
        ...atHero,
        sessionId: second,
      });

      await expect(inserted).rejects.toThrow();
      expect(await store.prototypeSessions.find(first)).toBeUndefined();
    });

    test("refuses a prototype session for a prototype not stored", async () => {
      const store = await open();
      await store.sessions.insert(parent, session);

      const inserted = store.prototypeSessions.insert(first, atHero);

      await expect(inserted).rejects.toThrow();
      expect(await store.prototypeSessions.find(first)).toBeUndefined();
    });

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
  });
}
