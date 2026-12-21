import { describe, expect, test } from "vitest";
import { randomSessionTokens } from "../../src/adapters/system/session-tokens.ts";
import { closeSession } from "../../src/application/close-session.ts";
import { openSession } from "../../src/application/open-session.ts";
import { resolveSession } from "../../src/application/resolve-session.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const guest = unwrap(parseEmail("guest@example.com"));

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function setup() {
  const store = inMemoryStore();
  const start = Date.parse("2026-03-01T08:00:00Z");
  let elapsed = 0;
  let notings = 0;
  const deps = {
    sessions: {
      ...store.sessions,
      noteSeen(...sighting: Parameters<typeof store.sessions.noteSeen>) {
        notings += 1;
        return store.sessions.noteSeen(...sighting);
      },
    },
    tokens: randomSessionTokens,
    clock: { now: () => new Date(start + elapsed) },
  };
  const open = openSession(deps);
  const resolve = resolveSession(deps);
  const close = closeSession(deps);
  return {
    store,
    open: (email: typeof owner) => open.execute({ email }),
    resolve: (token: Awaited<ReturnType<typeof open.execute>>) =>
      resolve.execute({ token }),
    close: (token: Awaited<ReturnType<typeof open.execute>>) =>
      close.execute({ token }),
    // How many times storage was asked to write down a sighting.
    notings: () => notings,
    // Moves the clock to this long after the start.
    at(time: number) {
      elapsed = time;
    },
  };
}

describe("sessions", () => {
  test("a token stands for who opened its session", async () => {
    const { open, resolve } = setup();

    const ofOwner = await open(owner);
    const ofGuest = await open(guest);

    expect(await resolve(ofOwner)).toBe(owner);
    expect(await resolve(ofGuest)).toBe(guest);
  });

  test("a token that no session has stands for no one", async () => {
    const { resolve } = setup();

    expect(await resolve(randomSessionTokens.draw())).toBeUndefined();
  });

  test("a session is stored under the hash of its token", async () => {
    const { store, open } = setup();

    const token = await open(owner);

    expect(await store.sessions.find(randomSessionTokens.idOf(token))).toEqual({
      email: owner,
      openedAt: new Date("2026-03-01T08:00:00Z"),
      lastSeenAt: new Date("2026-03-01T08:00:00Z"),
    });
  });

  test("closing a session ends it, and not the others of the same person", async () => {
    const { open, resolve, close } = setup();
    const here = await open(owner);
    const elsewhere = await open(owner);

    await close(here);

    expect(await resolve(here)).toBeUndefined();
    expect(await resolve(elsewhere)).toBe(owner);
  });

  test("a session lives as long as it is used at least once a day", async () => {
    const { open, resolve, at } = setup();
    const token = await open(owner);

    at(DAY - 1);
    const afterAlmostADay = await resolve(token);
    at(2 * DAY - 2);
    const afterAlmostAnother = await resolve(token);

    expect(afterAlmostADay).toBe(owner);
    expect(afterAlmostAnother).toBe(owner);
  });

  test("a session left unused for a day is over, for good", async () => {
    const { open, resolve, at } = setup();
    const token = await open(owner);

    at(DAY);
    const afterADay = await resolve(token);
    at(HOUR);
    const backInTime = await resolve(token);

    expect(afterADay).toBeUndefined();
    expect(backInTime).toBeUndefined();
  });

  test("a session is over seven days after it was opened, however much it is used", async () => {
    const { open, resolve, at } = setup();
    const token = await open(owner);
    for (let half = 1; half < 14; half += 1) {
      at(half * 12 * HOUR);
      await resolve(token);
    }

    at(7 * DAY - 1);
    const justBefore = await resolve(token);
    at(7 * DAY);
    const sevenDaysIn = await resolve(token);

    expect(justBefore).toBe(owner);
    expect(sevenDaysIn).toBeUndefined();
  });

  test("a sighting less than a minute after the last is not written down, and storage is not asked", async () => {
    const { store, open, resolve, at, notings } = setup();
    const token = await open(owner);
    const stored = () => store.sessions.find(randomSessionTokens.idOf(token));

    at(MINUTE - 1);
    await resolve(token);
    const soon = { ...(await stored()), notings: notings() };
    at(MINUTE);
    await resolve(token);
    const aMinuteIn = { ...(await stored()), notings: notings() };

    expect(soon).toMatchObject({
      lastSeenAt: new Date("2026-03-01T08:00:00Z"),
      notings: 0,
    });
    expect(aMinuteIn).toMatchObject({
      lastSeenAt: new Date("2026-03-01T08:01:00Z"),
      notings: 1,
    });
  });

  test("opening a session clears away those that are over", async () => {
    const { store, open, at } = setup();
    const old = randomSessionTokens.idOf(await open(owner));
    at(DAY - 1);
    const recent = randomSessionTokens.idOf(await open(owner));

    at(DAY);
    await open(guest);

    expect(await store.sessions.find(old)).toBeUndefined();
    expect(await store.sessions.find(recent)).toBeDefined();
  });
});
