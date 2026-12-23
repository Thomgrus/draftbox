import { describe, expect, test } from "vitest";
import {
  type Pass,
  parsePassChallenge,
  parsePassId,
} from "../../src/domain/pass.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import { parseSessionId, type Session } from "../../src/domain/session.ts";
import { unwrap } from "../unwrap.ts";
import { type OpenStore, owner } from "./store.ts";

const parent = unwrap(parseSessionId("a".repeat(64)));
const otherParent = unwrap(parseSessionId("b".repeat(64)));
// The first has the id of a session: the two are stored apart.
const first = unwrap(parsePassId("a".repeat(64)));
const second = unwrap(parsePassId("d".repeat(64)));
const STORED = { ok: true, value: undefined };

const at = (time: string) => new Date(`2026-03-01T${time}Z`);

const session: Session = {
  email: owner,
  openedAt: at("08:00:00"),
  lastSeenAt: at("09:00:00"),
};

// No prototype is stored under this id.
const pass: Pass = {
  sessionId: parent,
  prototypeId: unwrap(parsePrototypeId("p9aaaaaaaaaa")),
  challenge: unwrap(parsePassChallenge("c".repeat(64))),
  issuedAt: at("09:00:00.123"),
};
const later: Pass = {
  sessionId: otherParent,
  prototypeId: unwrap(parsePrototypeId("p8aaaaaaaaaa")),
  challenge: unwrap(parsePassChallenge("e".repeat(64))),
  issuedAt: at("09:00:01"),
};

// A storage that holds two sessions.
async function seeded(open: OpenStore) {
  const store = await open();
  await store.sessions.insert(parent, session);
  await store.sessions.insert(otherParent, session);
  return store;
}

export function passRepositoryContract(open: OpenStore): void {
  describe("PassRepository", () => {
    test("hands over a stored pass by its id, and leaves the others", async () => {
      const store = await seeded(open);

      const stored = [
        await store.passes.insert(first, pass),
        await store.passes.insert(second, later),
      ];

      expect(stored).toEqual([STORED, STORED]);
      expect(
        await store.passes.take(unwrap(parsePassId("b".repeat(64)))),
      ).toBeUndefined();
      expect(await store.passes.take(first)).toEqual(pass);
      expect(await store.passes.take(second)).toEqual(later);
    });

    test("hands a pass over once", async () => {
      const store = await seeded(open);
      await store.passes.insert(first, pass);
      await store.passes.take(first);

      expect(await store.passes.take(first)).toBeUndefined();
    });

    test("hands a pass to one of several that take it at once", async () => {
      const store = await seeded(open);
      await store.passes.insert(first, pass);

      const taken = await Promise.all(
        Array.from({ length: 8 }, () => store.passes.take(first)),
      );

      expect(taken.filter((one) => one !== undefined)).toEqual([pass]);
    });

    test("refuses a second pass under an id, and keeps the first", async () => {
      const store = await seeded(open);
      await store.passes.insert(first, pass);

      const inserted = store.passes.insert(first, later);

      await expect(inserted).rejects.toThrow();
      expect(await store.passes.take(first)).toEqual(pass);
    });

    test("stores no pass that depends on a session not stored", async () => {
      const store = await seeded(open);

      const inserted = await store.passes.insert(first, {
        ...pass,
        sessionId: unwrap(parseSessionId("c".repeat(64))),
      });

      expect(inserted).toEqual({ ok: false, error: "session-not-found" });
      expect(await store.passes.take(first)).toBeUndefined();
    });

    test("ends with the session it depends on, and leaves the others", async () => {
      const store = await seeded(open);
      await store.passes.insert(first, pass);
      await store.passes.insert(second, later);

      await store.sessions.delete(parent);

      expect(await store.passes.take(first)).toBeUndefined();
      expect(await store.passes.take(second)).toEqual(later);
    });

    test("deletes the passes issued at or before an instant, and no later one", async () => {
      const store = await seeded(open);
      await store.passes.insert(first, pass);
      await store.passes.insert(second, later);

      await store.passes.deleteIssuedBy(pass.issuedAt);

      expect(await store.passes.take(first)).toBeUndefined();
      expect(await store.passes.take(second)).toEqual(later);
    });

    test("keeps a pass issued after the instant", async () => {
      const store = await seeded(open);
      await store.passes.insert(first, pass);

      await store.passes.deleteIssuedBy(at("09:00:00.122"));

      expect(await store.passes.take(first)).toEqual(pass);
    });
  });
}
