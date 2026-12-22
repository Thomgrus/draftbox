import { describe, expect, test } from "vitest";
import { randomSessionTokens } from "../../src/adapters/system/session-tokens.ts";
import { openSession } from "../../src/application/open-session.ts";
import { resolveSession } from "../../src/application/resolve-session.ts";
import { beginSignIn, completeSignIn } from "../../src/application/sign-in.ts";
import { parseEmail } from "../../src/domain/email.ts";
import { unwrap } from "../unwrap.ts";
import { inMemoryIdentityProvider } from "./in-memory-identity-provider.ts";
import { inMemoryStore } from "./in-memory-store.ts";

const guest = "guest@example.com";
const owner = unwrap(parseEmail("owner@example.com"));
const REFUSED = { ok: false, error: "sign-in-refused" };

function setup() {
  const { provider, prove, decline } = inMemoryIdentityProvider();
  const deps = {
    ...inMemoryStore(),
    identity: provider,
    tokens: randomSessionTokens,
    clock: { now: () => new Date("2026-03-01T08:00:00Z") },
  };
  const resolve = resolveSession(deps);
  return {
    prove,
    decline,
    begin: beginSignIn(deps),
    complete: completeSignIn(deps),
    open: openSession(deps),
    who: (token: Parameters<typeof resolve.execute>[0]["token"]) =>
      resolve.execute({ token }),
  };
}

describe("signing in", () => {
  test("opens a session for the e-mail address someone proved", async () => {
    const { begin, complete, prove, who } = setup();
    const { url, transaction } = await begin.execute();
    const returned = await prove(url, { email: guest });

    const signedIn = await complete.execute({
      returned,
      transaction,
      presented: undefined,
    });

    expect(await who(unwrap(signedIn))).toBe(guest);
  });

  test("closes the session the browser presented, and opens another", async () => {
    const { begin, complete, prove, open, who } = setup();
    const presented = await open.execute({ email: owner });
    const elsewhere = await open.execute({ email: owner });
    const { url, transaction } = await begin.execute();
    const returned = await prove(url, { email: guest });

    const signedIn = await complete.execute({
      returned,
      transaction,
      presented,
    });

    expect(await who(presented)).toBeUndefined();
    expect(await who(unwrap(signedIn))).toBe(guest);
    expect(await who(elsewhere)).toBe(owner);
  });

  test("leaves the presented session open when the sign-in is refused", async () => {
    const { begin, complete, decline, open, who } = setup();
    const presented = await open.execute({ email: owner });
    const { url, transaction } = await begin.execute();
    const returned = await decline(url);

    const refused = await complete.execute({
      returned,
      transaction,
      presented,
    });

    expect(refused).toEqual(REFUSED);
    expect(await who(presented)).toBe(owner);
  });

  test("refuses what came back for another sign-in", async () => {
    const { begin, complete, prove } = setup();
    const mine = await begin.execute();
    const theirs = await begin.execute();
    const returned = await prove(theirs.url, { email: guest });

    const refused = await complete.execute({
      returned,
      transaction: mine.transaction,
      presented: undefined,
    });

    expect(refused).toEqual(REFUSED);
  });
});
