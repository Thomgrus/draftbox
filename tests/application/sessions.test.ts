import { describe, expect, test } from "vitest";
import { randomSessionTokens } from "../../src/adapters/system/session-tokens.ts";
import { closeSession } from "../../src/application/close-session.ts";
import { openSession } from "../../src/application/open-session.ts";
import {
  resolvePrototypeSession,
  resolveSession,
} from "../../src/application/resolve-session.ts";
import { foundSpaceAccess } from "../../src/domain/access.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { hero, landing, pricing } from "../contracts/store.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const guest = unwrap(parseEmail("guest@example.com"));

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

type Token = Awaited<ReturnType<typeof openSession>>;

function setup() {
  const store = inMemoryStore({
    spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
    prototypes: [hero, pricing],
  });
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
    prototypeSessions: store.prototypeSessions,
    tokens: randomSessionTokens,
    clock: { now: () => new Date(start + elapsed) },
  };
  const resolve = resolveSession(deps);
  const resolveAt = resolvePrototypeSession(deps);
  const close = closeSession(deps);
  return {
    store,
    open: (email: typeof owner) => openSession(deps, email),
    resolve: (token: Token) => resolve.execute({ token }),
    close: (token: Token) => close.execute({ token }),
    // Stands for a browser coming to the address of a prototype with a
    // session: gives the token it then shows there.
    async openAt(prototypeId: typeof hero.id, token: Token) {
      const shown = randomSessionTokens.draw();
      await store.prototypeSessions.insert(randomSessionTokens.idOf(shown), {
        sessionId: randomSessionTokens.idOf(token),
        prototypeId,
      });
      return shown;
    },
    resolveAt: (prototypeId: typeof hero.id, token: Token) =>
      resolveAt.execute({ token, prototypeId }),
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

describe("prototype sessions", () => {
  test("a token stands for who holds the session it depends on, at its prototype alone", async () => {
    const { open, openAt, resolveAt } = setup();
    const ofOwner = await openAt(hero.id, await open(owner));
    const ofGuest = await openAt(pricing.id, await open(guest));

    expect(await resolveAt(hero.id, ofOwner)).toBe(owner);
    expect(await resolveAt(pricing.id, ofGuest)).toBe(guest);
    expect(await resolveAt(pricing.id, ofOwner)).toBeUndefined();
  });

  test("the token of a session stands for no one at a prototype, and that of a prototype session for no one at the application", async () => {
    const { open, openAt, resolve, resolveAt } = setup();
    const session = await open(owner);
    const atHero = await openAt(hero.id, session);

    expect(await resolveAt(hero.id, session)).toBeUndefined();
    expect(await resolve(atHero)).toBeUndefined();
  });

  test("closing the session ends the prototype sessions that depend on it, and not the others", async () => {
    const { open, openAt, resolveAt, close } = setup();
    const here = await open(owner);
    const atHero = await openAt(hero.id, here);
    const atPricing = await openAt(pricing.id, here);
    const elsewhere = await openAt(hero.id, await open(owner));

    await close(here);

    expect(await resolveAt(hero.id, atHero)).toBeUndefined();
    expect(await resolveAt(pricing.id, atPricing)).toBeUndefined();
    expect(await resolveAt(hero.id, elsewhere)).toBe(owner);
  });

  test("a prototype session is over when the session it depends on is", async () => {
    const { open, openAt, resolveAt, at } = setup();
    const atHero = await openAt(hero.id, await open(owner));

    at(DAY - 1);
    const afterAlmostADay = await resolveAt(hero.id, atHero);
    at(7 * DAY);
    const sevenDaysIn = await resolveAt(hero.id, atHero);

    expect(afterAlmostADay).toBe(owner);
    expect(sevenDaysIn).toBeUndefined();
  });

  test("viewing a prototype counts as using the session", async () => {
    const { open, openAt, resolve, resolveAt, at } = setup();
    const session = await open(owner);
    const atHero = await openAt(hero.id, session);

    at(DAY - 1);
    await resolveAt(hero.id, atHero);
    at(2 * DAY - 2);

    expect(await resolve(session)).toBe(owner);
  });
});
