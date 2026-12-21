import { describe, expect, test } from "vitest";
import { parseSessionId, type Session } from "../../src/domain/session.ts";
import { unwrap } from "../unwrap.ts";
import { type OpenStore, owner, viewer } from "./store.ts";

const first = unwrap(parseSessionId("a".repeat(64)));
const second = unwrap(parseSessionId("b".repeat(64)));
const third = unwrap(parseSessionId("c".repeat(64)));

const at = (time: string) => new Date(`2026-03-01T${time}Z`);

const session: Session = {
  email: owner,
  openedAt: at("08:00:00.123"),
  lastSeenAt: at("09:30:00.456"),
};

export function sessionRepositoryContract(open: OpenStore): void {
  describe("SessionRepository", () => {
    test("finds a stored session by its id, and none by another", async () => {
      const store = await open();

      await store.sessions.insert(first, session);

      expect(await store.sessions.find(first)).toEqual(session);
      expect(await store.sessions.find(second)).toBeUndefined();
    });

    test("refuses a second session under an id, and keeps the first", async () => {
      const store = await open();
      await store.sessions.insert(first, session);

      const inserted = store.sessions.insert(first, {
        ...session,
        email: viewer,
      });

      await expect(inserted).rejects.toThrow();
      expect(await store.sessions.find(first)).toEqual(session);
    });

    test.each([
      ["before the stale instant", "09:30:00.457"],
      ["at the stale instant", "09:30:00.456"],
    ])(
      "writes down a sighting of a session last seen %s, and leaves the others",
      async (_, staleSince) => {
        const store = await open();
        const other = { ...session, email: viewer };
        await store.sessions.insert(first, session);
        await store.sessions.insert(second, other);

        await store.sessions.noteSeen(first, at("10:00:00"), at(staleSince));

        expect(await store.sessions.find(first)).toEqual({
          ...session,
          lastSeenAt: at("10:00:00"),
        });
        expect(await store.sessions.find(second)).toEqual(other);
      },
    );

    test("writes down no sighting of a session last seen after the stale instant", async () => {
      const store = await open();
      await store.sessions.insert(first, session);

      await store.sessions.noteSeen(first, at("10:00:00"), at("09:30:00.455"));

      expect(await store.sessions.find(first)).toEqual(session);
    });

    test("stores nothing when the session seen is not stored", async () => {
      const store = await open();

      await store.sessions.noteSeen(first, at("10:00:00"), at("10:00:00"));

      expect(await store.sessions.find(first)).toBeUndefined();
    });

    test("deletes a session, and leaves the others", async () => {
      const store = await open();
      await store.sessions.insert(first, session);
      await store.sessions.insert(second, session);

      await store.sessions.delete(first);
      await store.sessions.delete(third);

      expect(await store.sessions.find(first)).toBeUndefined();
      expect(await store.sessions.find(second)).toEqual(session);
    });

    test.each([
      ["opened at the instant given", "08:00:00.123", "09:00:00"],
      ["opened before it", "08:00:01", "09:00:00"],
      ["last seen at the instant given", "07:00:00", "09:30:00.456"],
      ["last seen before it", "07:00:00", "09:30:01"],
    ])("deletes a dead session: %s", async (_, openedAt, lastSeenAt) => {
      const store = await open();
      await store.sessions.insert(first, session);

      await store.sessions.deleteDead({
        openedAt: at(openedAt),
        lastSeenAt: at(lastSeenAt),
      });

      expect(await store.sessions.find(first)).toBeUndefined();
    });

    test("keeps a session opened and last seen after the instants given", async () => {
      const store = await open();
      await store.sessions.insert(first, session);

      await store.sessions.deleteDead({
        openedAt: at("08:00:00.122"),
        lastSeenAt: at("09:30:00.455"),
      });

      expect(await store.sessions.find(first)).toEqual(session);
    });
  });
}
