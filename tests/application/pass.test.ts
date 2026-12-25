import { describe, expect, test } from "vitest";
import {
  randomPassTickets,
  randomPassVerifiers,
  randomPrototypeSessionTokens,
  randomSessionTokens,
} from "../../src/adapters/system/session-tokens.ts";
import { closeSession } from "../../src/application/close-session.ts";
import { openSession } from "../../src/application/open-session.ts";
import {
  beginPass,
  issuePass,
  redeemPass,
} from "../../src/application/pass.ts";
import { resolvePrototypeSession } from "../../src/application/resolve-session.ts";
import { foundSpaceAccess } from "../../src/domain/access.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { parsePrototypeId } from "../../src/domain/prototype.ts";
import { hero, landing, pricing } from "../contracts/store.ts";
import { present, unwrap } from "../unwrap.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const owner = unwrap(parseEmail("owner@example.com"));
const guest = unwrap(parseEmail("guest@example.com"));
// No prototype has this id.
const nowhere = unwrap(parsePrototypeId("p9aaaaaaaaaa"));

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const DAY = 24 * 60 * MINUTE;

const REFUSED = { ok: false, error: "pass-refused" };
const NOT_FOUND = { ok: false, error: "prototype-not-found" };
const NO_SESSION = { ok: false, error: "session-not-found" } as const;

type Store = ReturnType<typeof inMemoryStore>;
type Browser = Parameters<ReturnType<typeof redeemPass>["execute"]>[0];
type Verifier = ReturnType<typeof randomPassVerifiers.draw>;

function setup(overrides: Partial<Store> = {}) {
  const store = {
    ...inMemoryStore({
      spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
      prototypes: [hero, pricing],
    }),
    ...overrides,
  };
  const start = Date.parse("2026-03-01T08:00:00Z");
  let elapsed = 0;
  const deps = {
    ...store,
    tokens: randomSessionTokens,
    prototypeTokens: randomPrototypeSessionTokens,
    tickets: randomPassTickets,
    verifiers: randomPassVerifiers,
    clock: { now: () => new Date(start + elapsed) },
  };
  const begin = beginPass(deps);
  const issue = issuePass(deps);
  const redeem = redeemPass(deps);
  const resolveAt = resolvePrototypeSession(deps);
  const close = closeSession(deps);
  const open = (email: typeof owner) => openSession(deps, email);
  return {
    store,
    start,
    open,
    begin: () => begin.execute(),
    issue: issue.execute,
    // Redeems as a browser that kept a verifier, whatever the challenge.
    redeem: (browser: Omit<Browser, "left"> & { verifier: Verifier }) =>
      redeem.execute({ ...browser, left: () => browser }),
    redeemAs: redeem.execute,
    close: (token: Awaited<ReturnType<typeof open>>) =>
      close.execute({ token }),
    // A browser of someone signed in that left the address of a prototype
    // and holds the ticket of its pass.
    async left(email: typeof owner, prototypeId = hero.id) {
      const token = await open(email);
      const { verifier, challenge } = begin.execute();
      const ticket = await issue.execute({ token, prototypeId, challenge });
      if (ticket === undefined) throw new Error("no pass was issued");
      return { token, verifier, ticket, prototypeId };
    },
    // Who a redeemed pass lets view a prototype.
    async viewerAt(
      prototypeId: typeof hero.id,
      redeemed: Awaited<ReturnType<typeof redeem.execute>>,
    ) {
      const { token } = unwrap(redeemed);
      return resolveAt.execute({ token, prototypeId });
    },
    // Moves the clock to this long after the start.
    at(time: number) {
      elapsed = time;
    },
  };
}

describe("a pass", () => {
  test("begins with a verifier and the challenge made from it, new each time", () => {
    const { begin } = setup();

    const first = begin();
    const second = begin();

    expect(first.challenge).toBe(
      randomPassVerifiers.challengeOf(first.verifier),
    );
    expect(second.verifier).not.toBe(first.verifier);
  });

  test("is stored under the hash of its ticket, for the session that asked", async () => {
    const { store, start, open, begin, issue, at } = setup();
    const token = await open(owner);
    const { challenge } = begin();
    at(5 * SECOND);

    const ticket = await issue({ token, prototypeId: hero.id, challenge });

    expect(
      await store.passes.take(randomPassTickets.idOf(present(ticket))),
    ).toEqual({
      sessionId: randomSessionTokens.idOf(token),
      prototypeId: hero.id,
      challenge,
      issuedAt: new Date(start + 5 * SECOND),
    });
  });

  test("is issued whether or not there is such a prototype, and whoever asks", async () => {
    const { open, begin, issue } = setup();
    const { challenge } = begin();

    const forNowhere = await issue({
      token: await open(owner),
      prototypeId: nowhere,
      challenge,
    });
    const forStranger = await issue({
      token: await open(guest),
      prototypeId: hero.id,
      challenge,
    });

    expect(forNowhere).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(forStranger).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  test("is not issued to a token that no session has", async () => {
    const { begin, issue } = setup();

    const ticket = await issue({
      token: randomSessionTokens.draw(),
      prototypeId: hero.id,
      challenge: begin().challenge,
    });

    expect(ticket).toBeUndefined();
  });

  test("is not issued to a session that is over", async () => {
    const { open, begin, issue, at } = setup();
    const token = await open(owner);
    at(DAY);

    const ticket = await issue({
      token,
      prototypeId: hero.id,
      challenge: begin().challenge,
    });

    expect(ticket).toBeUndefined();
  });

  test("is not issued when its session ends meanwhile", async () => {
    const real = inMemoryStore();
    const { open, begin, issue } = setup({
      ...real,
      passes: { ...real.passes, insert: async () => NO_SESSION },
    });

    const ticket = await issue({
      token: await open(owner),
      prototypeId: hero.id,
      challenge: begin().challenge,
    });

    expect(ticket).toBeUndefined();
  });

  test("is deleted when another is issued a minute later or more, and not before", async () => {
    const { store, left, at } = setup();
    const first = await left(owner);
    at(MINUTE - 1);
    const second = await left(owner);
    at(MINUTE);
    await left(owner);

    const ofFirst = await store.passes.take(
      randomPassTickets.idOf(first.ticket),
    );
    const ofSecond = await store.passes.take(
      randomPassTickets.idOf(second.ticket),
    );

    expect(ofFirst).toBeUndefined();
    expect(ofSecond).toBeDefined();
  });

  test("opens a prototype session for who holds its session, at its prototype", async () => {
    const { left, redeem, viewerAt } = setup();
    const browser = await left(owner);

    const redeemed = await redeem(browser);

    expect(await viewerAt(hero.id, redeemed)).toBe(owner);
    expect(await viewerAt(pricing.id, redeemed)).toBeUndefined();
  });

  test("asks what the browser kept for its challenge, and hands it back", async () => {
    const { open, begin, issue, redeemAs } = setup();
    const { verifier, challenge } = begin();
    const ticket = await issue({
      token: await open(owner),
      prototypeId: hero.id,
      challenge,
    });

    const redeemed = await redeemAs({
      ticket: present(ticket),
      prototypeId: hero.id,
      left: (asked) => ({ verifier, asked }),
    });

    expect(unwrap(redeemed).left).toEqual({ verifier, asked: challenge });
  });

  test("is refused to a browser that kept nothing, and opens nothing after", async () => {
    const { left, redeem, redeemAs } = setup();
    const browser = await left(owner);

    const refused = await redeemAs({ ...browser, left: () => undefined });

    expect(refused).toEqual(REFUSED);
    expect(await redeem(browser)).toEqual(REFUSED);
  });

  test("opens nothing twice", async () => {
    const { left, redeem } = setup();
    const browser = await left(owner);
    await redeem(browser);

    expect(await redeem(browser)).toEqual(REFUSED);
  });

  test("opens nothing after a first use that was refused", async () => {
    const { left, redeem, begin } = setup();
    const browser = await left(owner);
    await redeem({ ...browser, verifier: begin().verifier });

    expect(await redeem(browser)).toEqual(REFUSED);
  });

  test("is refused under a ticket that no pass has", async () => {
    const { left, redeem } = setup();
    const browser = await left(owner);

    const redeemed = await redeem({
      ...browser,
      ticket: randomPassTickets.draw(),
    });

    expect(redeemed).toEqual(REFUSED);
  });

  test("is refused at the address of another prototype", async () => {
    const { left, redeem } = setup();
    const browser = await left(owner);

    const redeemed = await redeem({ ...browser, prototypeId: pricing.id });

    expect(redeemed).toEqual(REFUSED);
  });

  test("is refused to a browser that kept another verifier", async () => {
    const { left, redeem, begin } = setup();
    const browser = await left(owner);

    const redeemed = await redeem({ ...browser, verifier: begin().verifier });

    expect(redeemed).toEqual(REFUSED);
  });

  test("is of use for less than a minute", async () => {
    const { left, redeem, viewerAt, at } = setup();
    const early = await left(owner);
    const late = await left(owner);

    at(MINUTE - 1);
    const inTime = await redeem(early);
    at(MINUTE);
    const tooLate = await redeem(late);

    expect(await viewerAt(hero.id, inTime)).toBe(owner);
    expect(tooLate).toEqual(REFUSED);
  });

  test("is refused once its session is closed", async () => {
    const { left, redeem, close } = setup();
    const browser = await left(owner);
    await close(browser.token);

    expect(await redeem(browser)).toEqual(REFUSED);
  });

  test("is refused once its session is over", async () => {
    const { open, begin, issue, redeem, at } = setup();
    const token = await open(owner);
    const { verifier, challenge } = begin();
    // Used twice a day, the session ends a week after it was opened.
    for (let time = DAY / 2; time < 7 * DAY - 1; time += DAY / 2) {
      at(time);
      await issue({ token, prototypeId: hero.id, challenge });
    }
    at(7 * DAY - 1);
    const ticket = await issue({ token, prototypeId: hero.id, challenge });
    at(7 * DAY);

    const redeemed = await redeem({
      ticket: present(ticket),
      verifier,
      prototypeId: hero.id,
    });

    expect(redeemed).toEqual(REFUSED);
  });

  test("tells who may not view the prototype that it is not found", async () => {
    const { left, redeem } = setup();
    const browser = await left(guest);

    expect(await redeem(browser)).toEqual(NOT_FOUND);
  });

  test("tells the same where there is no prototype", async () => {
    const { left, redeem } = setup();
    const browser = await left(owner, nowhere);

    expect(await redeem(browser)).toEqual(NOT_FOUND);
  });

  test("is refused when its session ends while it is redeemed", async () => {
    const real = inMemoryStore({
      spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
      prototypes: [hero],
    });
    const { left, redeem } = setup({
      ...real,
      prototypeSessions: {
        ...real.prototypeSessions,
        insert: async () => NO_SESSION,
      },
    });
    const browser = await left(owner);

    expect(await redeem(browser)).toEqual(REFUSED);
  });

  test("tells of no prototype when it is deleted while the pass is redeemed", async () => {
    const real = inMemoryStore({
      spaces: [{ space: landing, access: foundSpaceAccess(owner) }],
      prototypes: [hero],
    });
    const { left, redeem } = setup({
      ...real,
      prototypeSessions: {
        ...real.prototypeSessions,
        async insert(...session) {
          await real.prototypes.delete(hero.id, () => new Date());
          return real.prototypeSessions.insert(...session);
        },
      },
    });
    const browser = await left(owner);

    expect(await redeem(browser)).toEqual(NOT_FOUND);
  });
});
